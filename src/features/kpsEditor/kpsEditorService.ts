import * as crypto from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import { getSharedProjectRegistryStore } from '../projectRegistry/projectRegistryService';
import type { PolicyStudioProject } from '../projectRegistry/types';
import { SAVE_REQUEST_MESSAGE, SAVE_SHORTCUT_PANELS } from '../webviewSave/saveShortcut';
import { getSharedToolsHubService } from '../toolsSidebar/toolsHubService';
import {
  applyKpsTargetEdit,
  defaultStageTarget,
  resolveStageTarget,
  type KpsStageTarget,
} from './kpsStageGroups';
import {
  addRow,
  createMissing,
  isSessionDirty,
  moveRow,
  removeRow,
  setCell,
} from './kpsTableMutations';
import {
  buildKpsCellPatch,
  getKpsPanelShellHtml,
  renderKpsEditorHtml,
  renderKpsRowDetail,
  type KpsGridFocus,
} from './kpsPanelHtml';
import { listKpsRootsForProjects, type KpsRootCandidate } from './listKpsRoots';
import { syncRowOrderAcrossStages } from './kpsRowOrderSync';
import { rowKeyIdAt } from './kpsRowStages';
import { addKeyRowToOtherStages } from './kpsRowKeyPropagation';
import { loadKpsSession } from './loadKpsSession';
import { resolveKpsFollowActiveProject, resolveKpsOpenDecision } from './resolveKpsSelection';
import { KPS_EDITOR_TOOL } from './toolDescriptor';
import { writeDirtyKpsTables } from './kpsTableWriter';
import type { KpsSession } from './types';

function createNonce(): string {
  return crypto.randomBytes(16).toString('hex');
}

const BROWSE_KPS_FOLDER_LABEL = 'Browse KPS folder…';
const DISCARD_ACTION = 'Discard';
const REMOVE_ACTION = 'Remove';

type IncomingMessage = {
  gridScrollTop?: number;
  gridScrollLeft?: number;
  gridAtBottom?: boolean;
  focusCell?: KpsGridFocus;
} & (
  | { type: 'ready' }
  | { type: 'selectTable'; tableName: string }
  | { type: 'selectStage'; stageId: string }
  | { type: 'selectGroup'; memberIds: string[] }
  | {
      type: 'setCell';
      tableName: string;
      target: KpsStageTarget;
      rowIndex: number;
      column: string;
      value: string;
    }
  | { type: 'addRow'; tableName: string; target: KpsStageTarget }
  | { type: 'removeRow'; tableName: string; target: KpsStageTarget; rowIndex: number }
  | { type: 'moveRow'; tableName: string; target: KpsStageTarget; fromRowIndex: number; toRowIndex: number }
  | { type: 'createMissing'; tableName: string; stageId: string }
  | { type: 'save' }
  | { type: 'reload' }
  | { type: 'pickKps' }
  | { type: 'switchKps' }
  | { type: 'openSource'; source: 'json' | 'storeGroup' | 'typeGroup'; tableName: string; stageId: string }
  | { type: 'search'; query: string }
  | { type: 'toggleRowDetail'; tableName: string; keyId: string; expanded: boolean }
  | {
      type: 'setStageCell';
      tableName: string;
      stageId: string;
      rowIndex: number;
      column: string;
      value: string;
    }
);

type KpsQuickPickItem = vscode.QuickPickItem & {
  kind?: vscode.QuickPickItemKind;
  kpsRoot?: string;
  browse?: boolean;
};

export class KpsEditorService {
  private panel: vscode.WebviewPanel | undefined;
  private session: KpsSession | undefined;
  private selectedTableName: string | undefined;
  private stageTarget: KpsStageTarget | undefined;
  private kpsLabel: string | undefined;
  private followInFlight = false;
  private gridScrollTop = 0;
  private gridScrollLeft = 0;
  private gridAtBottom = false;
  private searchQuery = '';
  /** Per table: key ids of rows whose all-stages panel is open (display only). */
  private expandedRowKeys = new Map<string, Set<string>>();

  constructor(private readonly context: vscode.ExtensionContext) {}

  activate(): void {
    getSharedToolsHubService().registerTool(KPS_EDITOR_TOOL);

    const store = getSharedProjectRegistryStore();
    this.context.subscriptions.push(
      vscode.commands.registerCommand('policyStudioTools.openKpsEditor', () => this.openEditor()),
      vscode.commands.registerCommand(SAVE_SHORTCUT_PANELS.kpsEditor.command, () =>
        this.requestSaveFromShortcut(),
      ),
      store.onScopeChanged(() => {
        void this.handleActiveProjectChanged();
      }),
    );
  }

  /** Ctrl+S / Cmd+S while the panel is active: let the webview commit its focused input, then save. */
  private requestSaveFromShortcut(): void {
    void this.panel?.webview.postMessage({ type: SAVE_REQUEST_MESSAGE });
  }

  private async handleActiveProjectChanged(): Promise<void> {
    if (!this.panel || !this.session || this.followInFlight) {
      return;
    }

    const store = getSharedProjectRegistryStore();
    const allProjects = store.getProjectRegistry().projects;
    const candidates = listKpsRootsForProjects(allProjects);
    const decision = resolveKpsFollowActiveProject(
      candidates,
      allProjects,
      store.getScope(),
      this.session.kpsRoot,
    );

    if (decision.kind === 'noop') {
      return;
    }

    if (decision.kind === 'missing') {
      void vscode.window.showWarningMessage(
        `No sibling KPS/ with JSON tables found for "${decision.projectDisplayName}". Keeping the current KPS session.`,
      );
      return;
    }

    this.followInFlight = true;
    try {
      if (!(await this.confirmDiscardIfDirty())) {
        return;
      }
      this.loadAndShow(decision.candidate.kpsRoot, formatCandidateLabel(decision.candidate));
    } finally {
      this.followInFlight = false;
    }
  }

  private async openEditor(): Promise<void> {
    const store = getSharedProjectRegistryStore();
    const allProjects = store.getProjectRegistry().projects;
    const candidates = listKpsRootsForProjects(allProjects);
    const decision = resolveKpsOpenDecision(candidates, store.getScope());

    if (decision.kind === 'open') {
      if (!(await this.confirmDiscardIfDirty())) {
        return;
      }
      this.loadAndShow(decision.candidate.kpsRoot, formatCandidateLabel(decision.candidate));
      return;
    }

    const selection = await this.pickKpsRoot({
      placeHolder: 'Select which KPS tables to edit (type to filter)',
      allowCancel: true,
      forcePicker: true,
      projects: allProjects,
    });
    if (!selection) {
      return;
    }

    if (!(await this.confirmDiscardIfDirty())) {
      return;
    }

    this.loadAndShow(selection.kpsRoot, selection.label);
  }

  private async pickKpsRoot(options: {
    placeHolder: string;
    allowCancel: boolean;
    forcePicker: boolean;
    projects: PolicyStudioProject[];
  }): Promise<{ kpsRoot: string; label: string } | undefined> {
    const candidates = listKpsRootsForProjects(options.projects);

    if (candidates.length === 0 && options.projects.length === 0) {
      void vscode.window.showErrorMessage('No Policy Studio projects discovered in the workspace.');
      return undefined;
    }

    if (!options.forcePicker && candidates.length === 1) {
      const only = candidates[0];
      return { kpsRoot: only.kpsRoot, label: formatCandidateLabel(only) };
    }

    const items: KpsQuickPickItem[] = [
      ...candidates.map((candidate) => ({
        label: formatCandidateLabel(candidate),
        description: candidate.project.relativePath || candidate.project.rootPath,
        detail: `Stages: ${candidate.stageIds.join(', ')} — ${candidate.kpsRoot}`,
        kpsRoot: candidate.kpsRoot,
      })),
      { label: '', kind: vscode.QuickPickItemKind.Separator },
      {
        label: BROWSE_KPS_FOLDER_LABEL,
        description: 'Choose any KPS folder on disk',
        browse: true,
      },
    ];

    if (candidates.length === 0) {
      void vscode.window.showWarningMessage(
        'No sibling KPS/ folders with JSON tables were found for discovered projects. Browse to pick one, or check project discovery.',
      );
    }

    const picked = await vscode.window.showQuickPick(items, {
      placeHolder: options.placeHolder,
      matchOnDescription: true,
      matchOnDetail: true,
      ignoreFocusOut: true,
    });

    if (!picked) {
      return options.allowCancel ? undefined : undefined;
    }

    if (picked.browse) {
      const folder = await this.pickKpsFolder();
      if (!folder) {
        return undefined;
      }
      return {
        kpsRoot: folder,
        label: path.basename(path.dirname(folder)) || path.basename(folder),
      };
    }

    if (!picked.kpsRoot) {
      return undefined;
    }

    return { kpsRoot: picked.kpsRoot, label: picked.label };
  }

  private async confirmDiscardIfDirty(): Promise<boolean> {
    if (!this.session || !isSessionDirty(this.session)) {
      return true;
    }

    const confirm = await vscode.window.showWarningMessage(
      'Discard unsaved changes and reload from disk?',
      { modal: true },
      DISCARD_ACTION,
    );
    return confirm === DISCARD_ACTION;
  }

  private async pickKpsFolder(): Promise<string | undefined> {
    const folders = await vscode.window.showOpenDialog({
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false,
      openLabel: 'Select KPS folder',
      title: 'Select KPS folder',
    });
    return folders?.[0]?.fsPath;
  }

  private loadAndShow(kpsRoot: string, label?: string): void {
    const previousRoot = this.session?.kpsRoot;
    const sameKps =
      previousRoot !== undefined && path.resolve(previousRoot) === path.resolve(kpsRoot);

    this.resetGridScroll();
    try {
      this.session = loadKpsSession(kpsRoot);
      this.kpsLabel = label ?? path.basename(path.dirname(kpsRoot)) ?? path.basename(kpsRoot);

      if (!sameKps) {
        this.searchQuery = '';
        this.expandedRowKeys.clear();
        this.selectedTableName = this.session.tableNames[0];
        const table = this.selectedTableName
          ? this.session.tables[this.selectedTableName]
          : undefined;
        if (table) {
          this.stageTarget = defaultStageTarget(table, this.session.stageIds);
        } else {
          this.stageTarget = { kind: 'stage', stageId: this.session.stageIds[0] ?? '' };
        }
      } else {
        if (
          !this.selectedTableName ||
          !this.session.tables[this.selectedTableName]
        ) {
          this.selectedTableName = this.session.tableNames[0];
        }
        const table = this.selectedTableName
          ? this.session.tables[this.selectedTableName]
          : undefined;
        if (table) {
          this.stageTarget = this.stageTarget
            ? resolveStageTarget(this.stageTarget, table, this.session.stageIds)
            : defaultStageTarget(table, this.session.stageIds);
        } else {
          this.stageTarget = { kind: 'stage', stageId: this.session.stageIds[0] ?? '' };
        }
      }

      this.showPanel();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(`Failed to load KPS tables: ${message}`);
    }
  }

  private showPanel(): void {
    if (!this.session) {
      return;
    }

    if (this.panel) {
      this.panel.reveal();
      this.render();
      return;
    }

    const nonce = createNonce();
    this.panel = vscode.window.createWebviewPanel(
      SAVE_SHORTCUT_PANELS.kpsEditor.viewType,
      'KPS editor',
      vscode.ViewColumn.Active,
      { enableScripts: true, retainContextWhenHidden: true },
    );
    this.panel.webview.html = getKpsPanelShellHtml(nonce);

    this.panel.webview.onDidReceiveMessage((message: IncomingMessage) =>
      void this.handleMessage(message),
    );

    this.panel.onDidDispose(() => {
      this.panel = undefined;
    });
  }

  private resetGridScroll(): void {
    this.gridScrollTop = 0;
    this.gridScrollLeft = 0;
    this.gridAtBottom = false;
  }

  private rememberGridScroll(message: IncomingMessage): void {
    if (typeof message.gridScrollTop === 'number' && Number.isFinite(message.gridScrollTop)) {
      this.gridScrollTop = Math.max(0, Math.trunc(message.gridScrollTop));
    }
    if (typeof message.gridScrollLeft === 'number' && Number.isFinite(message.gridScrollLeft)) {
      this.gridScrollLeft = Math.max(0, Math.trunc(message.gridScrollLeft));
    }
    if (typeof message.gridAtBottom === 'boolean') {
      this.gridAtBottom = message.gridAtBottom;
    }
  }

  private render(view?: {
    preserveGridScroll?: boolean;
    scrollGridToEnd?: boolean;
    focusCell?: KpsGridFocus;
  }): void {
    if (!this.panel || !this.session) {
      return;
    }
    const titleLabel = this.kpsLabel ?? path.basename(this.session.kpsRoot);
    this.panel.title = `KPS: ${titleLabel}`;
    this.panel.webview.html = renderKpsEditorHtml(this.session, {
      cspSource: this.panel.webview.cspSource,
      tableName: this.selectedTableName,
      stageTarget: this.stageTarget,
      kpsLabel: titleLabel,
      gridScrollTop: view?.preserveGridScroll ? this.gridScrollTop : undefined,
      gridScrollLeft: view?.preserveGridScroll ? this.gridScrollLeft : undefined,
      scrollGridToEnd: view?.scrollGridToEnd,
      focusCell: view?.focusCell,
      searchQuery: this.searchQuery,
      expandedRowKeys: this.selectedTableName
        ? this.expandedRowKeys.get(this.selectedTableName)
        : undefined,
    });
  }

  private async handleMessage(message: IncomingMessage): Promise<void> {
    this.rememberGridScroll(message);

    if (!this.session && message.type !== 'switchKps' && message.type !== 'pickKps') {
      return;
    }

    switch (message.type) {
      case 'ready':
        this.render();
        break;
      case 'selectTable':
        this.resetGridScroll();
        this.selectedTableName = message.tableName;
        if (this.session && this.session.tables[message.tableName]) {
          this.stageTarget = defaultStageTarget(
            this.session.tables[message.tableName],
            this.session.stageIds,
          );
        }
        this.render();
        break;
      case 'selectStage':
        this.resetGridScroll();
        this.stageTarget = { kind: 'stage', stageId: message.stageId };
        this.render();
        break;
      case 'selectGroup':
        this.resetGridScroll();
        if (!this.session || !this.selectedTableName) {
          return;
        }
        {
          const table = this.session.tables[this.selectedTableName];
          const requested = { kind: 'group' as const, memberIds: message.memberIds };
          this.stageTarget = table
            ? resolveStageTarget(requested, table, this.session.stageIds)
            : requested;
        }
        this.render();
        break;
      case 'setCell':
        if (!this.session) {
          return;
        }
        {
          const gridStageId = gridStageOf(message.target);
          const keyBefore = rowKeyIdAt(this.session, message.tableName, gridStageId, message.rowIndex);
          const result = applyKpsTargetEdit(
            this.session,
            message.tableName,
            message.target,
            (stageId) => {
              setCell(
                this.session!,
                message.tableName,
                stageId,
                message.rowIndex,
                message.column,
                message.value,
              );
            },
          );
          if (result.applied) {
            this.stageTarget = result.target;
            const keyAfter = rowKeyIdAt(this.session, message.tableName, gridStageId, message.rowIndex);
            if (keyBefore !== keyAfter) {
              // The row's key changed: its open all-stages panel follows the row.
              this.moveExpandedKey(message.tableName, keyBefore, keyAfter);
              if (keyBefore === undefined && keyAfter !== undefined) {
                // A row (usually a new one) just got its key: add that key to every other stage.
                const edited = message.target.kind === 'group' ? message.target.memberIds : [gridStageId];
                const added = addKeyRowToOtherStages(
                  this.session,
                  message.tableName,
                  gridStageId,
                  message.rowIndex,
                  edited,
                );
                if (added.length > 0) {
                  const table = this.session.tables[message.tableName];
                  this.stageTarget = resolveStageTarget(result.target, table, this.session.stageIds);
                  void vscode.window.setStatusBarMessage(
                    `KPS: row also added to ${added.join(', ')}`,
                    5000,
                  );
                }
              }
              this.render({ preserveGridScroll: true, focusCell: focusCellFromMessage(message) });
              break;
            }
            const patch = buildKpsCellPatch(this.session, message.tableName, result.target, {
              rowIndex: message.rowIndex,
              column: message.column,
            });
            if (patch && this.panel) {
              void this.panel.webview.postMessage({ type: 'cellPatch', patch });
            } else {
              this.render({
                preserveGridScroll: true,
                focusCell: focusCellFromMessage(message),
              });
            }
          }
        }
        break;
      case 'addRow':
        if (!this.session) {
          return;
        }
        {
          const result = applyKpsTargetEdit(
            this.session,
            message.tableName,
            message.target,
            (stageId) => {
              addRow(this.session!, message.tableName, stageId);
            },
          );
          if (result.applied) {
            this.stageTarget = result.target;
            this.render({
              preserveGridScroll: true,
              scrollGridToEnd: this.gridAtBottom,
            });
          }
        }
        break;
      case 'removeRow':
        await this.handleRemoveRow(message.tableName, message.target, message.rowIndex);
        break;
      case 'moveRow':
        this.handleMoveRow(message.tableName, message.target, message.fromRowIndex, message.toRowIndex);
        break;
      case 'createMissing':
        if (!this.session) {
          return;
        }
        createMissing(this.session, message.tableName, message.stageId);
        this.stageTarget = { kind: 'stage', stageId: message.stageId };
        this.render({ preserveGridScroll: true });
        break;
      case 'save':
        await this.handleSave();
        break;
      case 'reload':
        await this.handleReload();
        break;
      case 'pickKps':
        await this.handlePickKps();
        break;
      case 'switchKps':
        await this.handleSwitchKps();
        break;
      case 'openSource':
        await this.handleOpenSource(message.source, message.tableName, message.stageId);
        break;
      case 'search':
        // Rows are filtered in the webview; only remember the query for re-renders.
        this.searchQuery = typeof message.query === 'string' ? message.query : '';
        break;
      case 'toggleRowDetail':
        this.handleToggleRowDetail(message.tableName, message.keyId, message.expanded);
        break;
      case 'setStageCell':
        this.handleSetStageCell(message);
        break;
    }
  }

  private moveExpandedKey(tableName: string, from: string | undefined, to: string | undefined): void {
    const keys = this.expandedRowKeys.get(tableName);
    if (!keys || from === undefined || !keys.has(from)) {
      return;
    }
    keys.delete(from);
    if (to !== undefined) {
      keys.add(to);
    }
  }

  private handleToggleRowDetail(tableName: string, keyId: string, expanded: boolean): void {
    if (!this.session || typeof keyId !== 'string' || !this.session.tables[tableName]) {
      return;
    }
    let keys = this.expandedRowKeys.get(tableName);
    if (!keys) {
      keys = new Set();
      this.expandedRowKeys.set(tableName, keys);
    }
    if (!expanded) {
      keys.delete(keyId);
      return;
    }
    keys.add(keyId);
    const table = this.session.tables[tableName];
    const target = resolveStageTarget(
      this.stageTarget ?? defaultStageTarget(table, this.session.stageIds),
      table,
      this.session.stageIds,
    );
    const html = renderKpsRowDetail(this.session, tableName, keyId, gridStageOf(target));
    void this.panel?.webview.postMessage({ type: 'rowDetail', keyId, html });
  }

  /**
   * An edit in a row's all-stages panel: writes that one stage only, whatever
   * the grid shows, and keeps the grid's selection when it still exists.
   */
  private handleSetStageCell(message: IncomingMessage & { type: 'setStageCell' }): void {
    if (!this.session) {
      return;
    }
    const table = this.session.tables[message.tableName];
    const stage = table?.stages[message.stageId];
    if (!table || !stage || stage.status !== 'present' || !stage.rows[message.rowIndex]) {
      return;
    }
    const before =
      this.stageTarget ?? defaultStageTarget(table, this.session.stageIds);
    const gridBefore = gridStageOf(resolveStageTarget(before, table, this.session.stageIds));
    const keyBefore = rowKeyIdAt(this.session, message.tableName, message.stageId, message.rowIndex);

    setCell(
      this.session,
      message.tableName,
      message.stageId,
      message.rowIndex,
      message.column,
      message.value,
    );

    const target = resolveStageTarget(before, table, this.session.stageIds);
    this.stageTarget = target;
    const keyAfter = rowKeyIdAt(this.session, message.tableName, message.stageId, message.rowIndex);
    const targetChanged = JSON.stringify(target) !== JSON.stringify(before);
    if (keyBefore !== keyAfter || targetChanged) {
      if (keyBefore !== keyAfter && message.stageId === gridBefore) {
        this.moveExpandedKey(message.tableName, keyBefore, keyAfter);
      }
      this.render({ preserveGridScroll: true });
      return;
    }
    const patch = buildKpsCellPatch(this.session, message.tableName, target, {
      rowIndex: message.rowIndex,
      column: message.column,
      stageId: message.stageId,
      fromDetail: true,
    });
    if (patch && this.panel) {
      void this.panel.webview.postMessage({ type: 'cellPatch', patch });
    } else {
      this.render({ preserveGridScroll: true });
    }
  }

  private async handleOpenSource(
    source: 'json' | 'storeGroup' | 'typeGroup',
    tableName: string,
    stageId: string,
  ): Promise<void> {
    if (!this.session) {
      return;
    }

    const table = this.session.tables[tableName];
    if (!table) {
      void vscode.window.showWarningMessage(`Unknown table "${tableName}".`);
      return;
    }

    let filePath: string | undefined;
    if (source === 'json') {
      filePath = table.stages[stageId]?.filePath;
    } else if (source === 'storeGroup') {
      filePath = table.storeGroupPath;
    } else {
      filePath = table.typeGroupPath;
    }

    if (!filePath) {
      const label =
        source === 'json' ? 'JSON' : source === 'storeGroup' ? 'Store Group' : 'Type Group';
      void vscode.window.showWarningMessage(`No ${label} file is linked for this table.`);
      return;
    }

    try {
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(filePath));
      await vscode.window.showTextDocument(document, { preview: false, viewColumn: vscode.ViewColumn.Beside });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(`Could not open ${filePath}: ${message}`);
    }
  }

  private handleMoveRow(
    tableName: string,
    target: KpsStageTarget,
    fromRowIndex: number,
    toRowIndex: number,
  ): void {
    if (!this.session) {
      return;
    }

    const result = applyKpsTargetEdit(
      this.session,
      tableName,
      target,
      (stageId) => {
        moveRow(this.session!, tableName, stageId, fromRowIndex, toRowIndex);
      },
    );
    if (result.applied) {
      const editedIds = target.kind === 'group' ? target.memberIds : [target.stageId];
      const sourceId = this.session.stageIds.find((id) => editedIds.includes(id));
      const otherPresent = this.session.stageIds.some(
        (id) => !editedIds.includes(id) && this.session!.tables[tableName]?.stages[id]?.status === 'present',
      );
      if (sourceId && otherPresent && !this.session.tables[tableName]?.keyColumn) {
        void vscode.window.showWarningMessage(
          `KPS: row order was not applied to other stages because the Store Group of ${tableName} defines no usable key.`,
        );
      } else if (sourceId) {
        const synced = syncRowOrderAcrossStages(this.session, tableName, sourceId, editedIds);
        if (synced.length > 0) {
          void vscode.window.setStatusBarMessage(
            `KPS: row order also applied to ${synced.join(', ')}`,
            5000,
          );
        }
      }
      this.stageTarget = result.target;
      this.render({ preserveGridScroll: true });
    }
  }

  private async handleRemoveRow(
    tableName: string,
    target: KpsStageTarget,
    rowIndex: number,
  ): Promise<void> {
    if (!this.session) {
      return;
    }

    const label =
      target.kind === 'group'
        ? this.session.stageIds.filter((id) => target.memberIds.includes(id)).join('/')
        : target.stageId;
    const confirm = await vscode.window.showWarningMessage(
      `Remove row ${rowIndex + 1} from ${label}?`,
      { modal: true },
      REMOVE_ACTION,
    );
    if (confirm !== REMOVE_ACTION) {
      return;
    }

    const result = applyKpsTargetEdit(this.session, tableName, target, (stageId) => {
      removeRow(this.session!, tableName, stageId, rowIndex);
    });
    if (result.applied) {
      this.stageTarget = result.target;
      this.render({ preserveGridScroll: true });
    }
  }

  private async handleSwitchKps(): Promise<void> {
    const store = getSharedProjectRegistryStore();
    const selection = await this.pickKpsRoot({
      placeHolder: 'Switch KPS set (type to filter by policy or path)',
      allowCancel: true,
      forcePicker: true,
      projects: store.getProjectRegistry().projects,
    });
    if (!selection) {
      return;
    }

    if (!(await this.confirmDiscardIfDirty())) {
      return;
    }

    this.loadAndShow(selection.kpsRoot, selection.label);
  }

  private async handleSave(): Promise<void> {
    if (!this.session) {
      return;
    }

    try {
      const result = writeDirtyKpsTables(this.session);
      this.render({ preserveGridScroll: true });

      if (result.written.length > 0) {
        void vscode.window.showInformationMessage(
          `Saved ${result.written.length} KPS table file(s).`,
        );
      } else {
        void vscode.window.showInformationMessage('No changes to save.');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(`Failed to save KPS tables: ${message}`);
    }
  }

  private async handleReload(): Promise<void> {
    if (!this.session) {
      return;
    }

    const kpsRoot = this.session.kpsRoot;
    const label = this.kpsLabel;

    if (!(await this.confirmDiscardIfDirty())) {
      return;
    }

    this.loadAndShow(kpsRoot, label);
  }

  private async handlePickKps(): Promise<void> {
    const folder = await this.pickKpsFolder();
    if (!folder) {
      return;
    }

    if (!(await this.confirmDiscardIfDirty())) {
      return;
    }

    this.loadAndShow(folder);
  }
}

function gridStageOf(target: KpsStageTarget): string {
  return target.kind === 'group' ? target.memberIds[0] ?? '' : target.stageId;
}

function focusCellFromMessage(message: IncomingMessage): KpsGridFocus | undefined {
  const cell = message.focusCell;
  if (!cell || typeof cell.column !== 'string' || cell.column.length === 0) {
    return undefined;
  }
  if (!Number.isInteger(cell.rowIndex) || cell.rowIndex < 0) {
    return undefined;
  }
  const focus: KpsGridFocus = { rowIndex: cell.rowIndex, column: cell.column };
  if (Number.isInteger(cell.selectionStart) && Number.isInteger(cell.selectionEnd)) {
    focus.selectionStart = cell.selectionStart;
    focus.selectionEnd = cell.selectionEnd;
  }
  return focus;
}

function formatCandidateLabel(candidate: KpsRootCandidate): string {
  if (candidate.bundleName && candidate.bundleName !== candidate.project.displayName) {
    return `${candidate.bundleName} — ${candidate.project.displayName}`;
  }
  return candidate.project.displayName;
}
