import * as crypto from 'crypto';
import * as vscode from 'vscode';
import { getSharedProjectRegistryStore } from '../projectRegistry/projectRegistryService';
import { getSharedToolsHubService } from '../toolsSidebar/toolsHubService';
import {
  renderCertificateBrowserHtml,
  type CertificateStatusFilter,
  type CertificateView,
} from './certificatePanelHtml';
import { loadCertificateSession, locationLabel } from './loadCertificateSession';
import { CERTIFICATE_BROWSER_TOOL } from './toolDescriptor';
import type { CertificateCopy, CertificateInventoryScope, CertificateSession } from './types';

type Scrolls = { inventoryScrollTop?: number; detailScrollTop?: number };

type IncomingMessage =
  | ({ type: 'search'; query: string; selectionStart: number | null; selectionEnd: number | null } & Scrolls)
  | ({ type: 'select'; groupId: string; view?: CertificateView } & Scrolls)
  | ({ type: 'refresh' } & Scrolls)
  | { type: 'setInventoryScope'; scope: CertificateInventoryScope }
  | { type: 'setStatusFilter'; filter: CertificateStatusFilter }
  | { type: 'setView'; view: CertificateView }
  | { type: 'openFile'; copyId: string; which: 'yaml' | 'cert' | 'key' }
  | { type: 'openGroupFile'; groupId: string; which: 'yaml' | 'cert' | 'key' | 'reveal' }
  | { type: 'openUsage'; usageIndex: number }
  | { type: 'copyText'; text: string };

export class CertificateBrowserService {
  private panel: vscode.WebviewPanel | undefined;
  private session: CertificateSession | undefined;
  private scope: CertificateInventoryScope = 'allProjects';
  private selectedId: string | undefined;
  private query = '';
  private statusFilter: CertificateStatusFilter = 'all';
  private view: CertificateView = 'list';
  private nonce = '';

  constructor(private readonly context: vscode.ExtensionContext) {}

  activate(): void {
    getSharedToolsHubService().registerTool(CERTIFICATE_BROWSER_TOOL);
    const store = getSharedProjectRegistryStore();
    this.context.subscriptions.push(
      vscode.commands.registerCommand(CERTIFICATE_BROWSER_TOOL.command, () => this.open()),
      store.onScopeChanged(() => {
        if (this.panel && this.scope === 'inScope') {
          this.reload();
        }
      }),
    );
  }

  private projects() {
    const store = getSharedProjectRegistryStore();
    return this.scope === 'allProjects' ? store.getProjectRegistry().projects : store.getProjectsInScope();
  }

  private async open(): Promise<void> {
    if (this.projects().length === 0) {
      await vscode.window.showWarningMessage('No Policy Studio projects found.');
      return;
    }
    if (this.panel) {
      this.panel.reveal();
    } else {
      this.nonce = crypto.randomBytes(16).toString('hex');
      this.panel = vscode.window.createWebviewPanel(
        'policyStudio.certificateBrowser',
        'Certificates',
        vscode.ViewColumn.Active,
        { enableScripts: true, retainContextWhenHidden: true },
      );
      this.panel.webview.onDidReceiveMessage((message: IncomingMessage) => void this.handle(message));
      this.panel.onDidDispose(() => {
        this.panel = undefined;
        this.session = undefined;
        this.selectedId = undefined;
        this.query = '';
        this.statusFilter = 'all';
        this.view = 'list';
      });
    }
    this.reload();
  }

  private reload(scrolls: Scrolls = {}): void {
    this.session = loadCertificateSession(this.projects(), { inventoryScope: this.scope });
    this.render(scrolls);
  }

  private render(scrolls: Scrolls = {}, restoreSearchFocus = false, selection?: [number, number]): void {
    if (!this.panel || !this.session) {
      return;
    }
    this.panel.webview.html = renderCertificateBrowserHtml(this.session, {
      nonce: this.nonce,
      cspSource: this.panel.webview.cspSource,
      selectedId: this.selectedId,
      query: this.query,
      statusFilter: this.statusFilter,
      view: this.view,
      restoreSearchFocus,
      searchSelectionStart: selection?.[0],
      searchSelectionEnd: selection?.[1],
      inventoryScrollTop: scrolls.inventoryScrollTop,
      detailScrollTop: scrolls.detailScrollTop,
    });
  }

  private async handle(message: IncomingMessage): Promise<void> {
    if (!this.session) {
      return;
    }
    switch (message.type) {
      case 'search':
        this.query = message.query;
        this.render(
          { inventoryScrollTop: message.inventoryScrollTop },
          true,
          [message.selectionStart ?? message.query.length, message.selectionEnd ?? message.query.length],
        );
        break;
      case 'select':
        this.selectedId = message.groupId;
        if (message.view) {
          this.view = message.view;
        }
        this.render({ inventoryScrollTop: message.inventoryScrollTop });
        break;
      case 'refresh':
        this.reload(message);
        break;
      case 'setInventoryScope':
        this.scope = message.scope;
        this.reload();
        break;
      case 'setStatusFilter':
        this.statusFilter = message.filter;
        this.render();
        break;
      case 'setView':
        this.view = message.view;
        this.render();
        break;
      case 'openFile': {
        const copy = this.session.groups.flatMap((group) => group.copies).find((item) => item.id === message.copyId);
        if (!copy) {
          return;
        }
        const filePath =
          message.which === 'cert' ? copy.certFilePath : message.which === 'key' ? copy.keyFilePath : copy.filePath;
        if (filePath) {
          await this.openAt(filePath, message.which === 'yaml' ? copy.startOffset : 0);
        }
        break;
      }
      case 'openGroupFile':
        await this.openGroupFile(message.groupId, message.which);
        break;
      case 'openUsage': {
        const usage = this.session.usages[message.usageIndex];
        if (usage) {
          await this.openAt(usage.filePath, usage.startOffset);
        }
        break;
      }
      case 'copyText':
        await vscode.env.clipboard.writeText(message.text);
        void vscode.window.setStatusBarMessage('Certificate PEM copied', 2000);
        break;
    }
  }

  /** Open a file of the certificate; asks which copy when it sits in several places. */
  private async openGroupFile(groupId: string, which: 'yaml' | 'cert' | 'key' | 'reveal'): Promise<void> {
    const group = this.session?.groups.find((item) => item.id === groupId);
    if (!group) {
      return;
    }
    const pick = (copy: CertificateCopy) =>
      which === 'yaml' ? copy.filePath : which === 'key' ? copy.keyFilePath : copy.certFilePath;
    const candidates = group.copies.filter((copy) => pick(copy));
    let chosen = candidates[0];
    if (candidates.length > 1) {
      const item = await vscode.window.showQuickPick(
        candidates.map((copy) => ({
          label: copy.projectDisplayName,
          description: `${locationLabel(copy)} · ${copy.name}`,
          detail: pick(copy),
          copy,
        })),
        { placeHolder: 'This certificate is in several places. Which file?' },
      );
      if (!item) {
        return;
      }
      chosen = item.copy;
    }
    const filePath = chosen && pick(chosen);
    if (!filePath) {
      return;
    }
    if (which === 'reveal') {
      await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(filePath));
      return;
    }
    await this.openAt(filePath, which === 'yaml' ? chosen.startOffset : 0);
  }

  private async openAt(filePath: string, offset: number): Promise<void> {
    try {
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(filePath));
      const position = document.positionAt(offset);
      await vscode.window.showTextDocument(document, {
        selection: new vscode.Selection(position, position),
        viewColumn: vscode.ViewColumn.Beside,
      });
    } catch {
      await vscode.window.showErrorMessage(`Could not open ${filePath}. Refresh the Certificates view and try again.`);
    }
  }
}
