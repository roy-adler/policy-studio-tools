import { STATUS_LABELS } from './decodeCertificate';
import { locationLabel, searchCertificateGroups } from './loadCertificateSession';
import type {
  CertificateCopy,
  CertificateGroup,
  CertificateSession,
  CertificateStatus,
  PrivateKeyState,
} from './types';

export type CertificateView = 'list' | 'matrix';
export type CertificateStatusFilter = 'all' | 'problems' | CertificateStatus;

export interface CertificatePanelState {
  nonce: string;
  cspSource: string;
  selectedId?: string;
  query: string;
  statusFilter: CertificateStatusFilter;
  view: CertificateView;
  searchSelectionStart?: number;
  searchSelectionEnd?: number;
  restoreSearchFocus?: boolean;
  inventoryScrollTop?: number;
  detailScrollTop?: number;
}

const FILTER_LABELS: Array<[CertificateStatusFilter, string]> = [
  ['all', 'All states'],
  ['problems', 'Needs attention'],
  ['expired', STATUS_LABELS.expired],
  ['expiring', STATUS_LABELS.expiring],
  ['valid', STATUS_LABELS.valid],
  ['notYetValid', STATUS_LABELS.notYetValid],
  ['unreadable', STATUS_LABELS.unreadable],
];

const KEY_LABELS: Record<PrivateKeyState, string> = {
  none: 'No',
  matches: 'Yes',
  mismatch: 'Does not match the certificate',
  unreadable: 'Present, could not be read',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function groupNeedsAttention(group: CertificateGroup): boolean {
  return (
    group.status !== 'valid' ||
    group.sharedNames.length > 0 ||
    group.copies.some((copy) => copy.privateKey === 'mismatch' || copy.privateKey === 'unreadable')
  );
}

export function filterCertificateGroups(
  groups: CertificateGroup[],
  query: string,
  statusFilter: CertificateStatusFilter,
): CertificateGroup[] {
  return searchCertificateGroups(groups, query).filter((group) => {
    if (statusFilter === 'all') {
      return true;
    }
    if (statusFilter === 'problems') {
      return groupNeedsAttention(group);
    }
    return group.status === statusFilter;
  });
}

function formatDate(iso: string): string {
  return iso.slice(0, 10);
}

export function statusText(group: CertificateGroup): string {
  const label = STATUS_LABELS[group.status];
  if (group.daysLeft === undefined) {
    return label;
  }
  if (group.status === 'expired') {
    const days = -group.daysLeft;
    return `${label} ${days === 0 ? 'today' : `${days} day${days === 1 ? '' : 's'} ago`}`;
  }
  if (group.status === 'valid' || group.status === 'expiring') {
    return `${label} · ${group.daysLeft} day${group.daysLeft === 1 ? '' : 's'} left`;
  }
  return label;
}

function statusPill(group: CertificateGroup): string {
  return `<span class="pill status-${group.status}">${escapeHtml(statusText(group))}</span>`;
}

function projectCount(group: CertificateGroup): number {
  return new Set(group.copies.map((copy) => copy.projectId)).size;
}

function renderRow(group: CertificateGroup, selectedId: string): string {
  const projects = projectCount(group);
  const subtitle = group.info?.commonName && !group.names.includes(group.info.commonName)
    ? group.info.commonName
    : '';
  const expiry = group.info ? `until ${formatDate(group.info.validTo)}` : group.copies[0].error ?? '';
  const warnings = [
    group.sharedNames.length ? 'name reused' : '',
    group.copies.some((copy) => copy.privateKey === 'mismatch') ? 'key mismatch' : '',
  ].filter(Boolean);
  return `<button class="cert-row${group.id === selectedId ? ' selected' : ''}" data-id="${escapeHtml(group.id)}">
    <span class="cert-name"><span class="dot status-${group.status}"></span>${escapeHtml(group.names.join(' · '))}</span>
    ${subtitle ? `<span class="cert-meta">${escapeHtml(subtitle)}</span>` : ''}
    <span class="cert-meta">${escapeHtml(expiry)} · ${projects} project${projects === 1 ? '' : 's'}${
      group.copies.length > projects ? ` · ${group.copies.length} copies` : ''
    }${warnings.length ? ` · <span class="warn-text">${escapeHtml(warnings.join(', '))}</span>` : ''}</span>
  </button>`;
}

function renderInventory(groups: CertificateGroup[], selectedId: string): string {
  const sections: Array<[string, CertificateGroup[]]> = [
    ['Expired', groups.filter((group) => group.status === 'expired')],
    ['Expiring soon', groups.filter((group) => group.status === 'expiring')],
    ['Unreadable', groups.filter((group) => group.status === 'unreadable')],
    ['Not yet valid', groups.filter((group) => group.status === 'notYetValid')],
    ['Valid', groups.filter((group) => group.status === 'valid')],
  ];
  return sections
    .filter(([, list]) => list.length > 0)
    .map(
      ([label, list]) => `<section class="cert-group">
        <h2>${label} (${list.length})</h2>
        ${list.map((group) => renderRow(group, selectedId)).join('')}
      </section>`,
    )
    .join('');
}

function row(label: string, value: string | undefined, mono = false): string {
  if (!value) {
    return '';
  }
  return `<tr><th>${escapeHtml(label)}</th><td${mono ? ' class="mono"' : ''}>${escapeHtml(value)}</td></tr>`;
}

function keyCell(copy: CertificateCopy): string {
  const css = copy.privateKey === 'mismatch' || copy.privateKey === 'unreadable' ? ' class="warn-text"' : '';
  return `<span${css}>${escapeHtml(KEY_LABELS[copy.privateKey])}</span>`;
}

function renderDetails(
  session: CertificateSession,
  group: CertificateGroup,
): string {
  const info = group.info;
  const usageIndex = new Map<string, number[]>();
  session.usages.forEach((usage, index) => {
    usageIndex.set(usage.copyId, [...(usageIndex.get(usage.copyId) ?? []), index]);
  });

  const sameNameGroups = session.groups.filter(
    (other) =>
      other.id !== group.id &&
      other.names.some((name) => group.sharedNames.some((shared) => shared.toLowerCase() === name.toLowerCase())),
  );
  const sameNameNotice = sameNameGroups.length
    ? `<div class="notice">The name ${group.sharedNames
        .map((name) => `<strong>${escapeHtml(name)}</strong>`)
        .join(', ')} is also used for ${sameNameGroups.length === 1 ? 'a different certificate' : `${sameNameGroups.length} different certificates`}:
        ${sameNameGroups
          .map(
            (other) => `<button class="link select-group" data-id="${escapeHtml(other.id)}">${escapeHtml(
              other.copies
                .map((copy) => `${copy.projectDisplayName}${copy.location.kind === 'env' ? ` (ENV ${copy.location.stage})` : ''}`)
                .filter((value, index, all) => all.indexOf(value) === index)
                .join(', '),
            )} — ${escapeHtml(statusText(other))}</button>`,
          )
          .join('')}
      </div>`
    : '';

  const errors = group.copies
    .filter((copy) => copy.error)
    .map((copy) => `<div class="notice">${escapeHtml(copy.projectDisplayName)} · ${escapeHtml(copy.name)}: ${escapeHtml(copy.error ?? '')}</div>`)
    .join('');

  const certificateTable = info
    ? `<table class="props"><tbody>
        ${row('Subject', info.subject.replace(/\n/g, ', '))}
        ${row('Issuer', info.issuer.replace(/\n/g, ', '))}
        ${row('Valid from', formatDate(info.validFrom))}
        ${row('Valid to', `${formatDate(info.validTo)} (${statusText(group)})`)}
        ${row('Serial number', info.serialNumber, true)}
        ${row('SHA-256', info.fingerprint256, true)}
        ${row('SHA-1', info.fingerprint1, true)}
        ${row('Public key', info.publicKey)}
        ${row('Subject alt names', info.subjectAltName)}
        ${row('Key usage', info.keyUsage.join(', '))}
        ${row('CA certificate', info.isCA ? 'Yes' : 'No')}
        ${row('Self-signed', info.selfSigned ? 'Yes' : 'No')}
      </tbody></table>`
    : '';

  const copyRows = group.copies
    .map((copy) => {
      const count = usageIndex.get(copy.id)?.length ?? 0;
      return `<tr>
        <td>${escapeHtml(copy.projectDisplayName)}</td>
        <td>${escapeHtml(locationLabel(copy))}</td>
        <td>${escapeHtml(copy.name)}</td>
        <td>${keyCell(copy)}</td>
        <td>${count}</td>
        <td class="actions">
          <button class="open-file" data-copy="${escapeHtml(copy.id)}" data-which="yaml">Open .yaml</button>
          ${copy.certFilePath ? `<button class="open-file" data-copy="${escapeHtml(copy.id)}" data-which="cert">Open .pem</button>` : ''}
          ${copy.keyFilePath ? `<button class="open-file" data-copy="${escapeHtml(copy.id)}" data-which="key">Open key</button>` : ''}
        </td>
      </tr>`;
    })
    .join('');

  const usageRows = group.copies
    .flatMap((copy) => (usageIndex.get(copy.id) ?? []).map((index) => ({ copy, index })))
    .filter(({ index }, position, all) => {
      const usage = session.usages[index];
      return (
        all.findIndex(
          (other) =>
            session.usages[other.index].filePath === usage.filePath &&
            session.usages[other.index].startOffset === usage.startOffset,
        ) === position
      );
    })
    .map(({ index }) => {
      const usage = session.usages[index];
      return `<button class="usage-row" data-usage="${index}">
        <span><strong>${escapeHtml(usage.projectDisplayName)}</strong> · ${escapeHtml(usage.label)}</span>
        <span class="cert-meta">${escapeHtml(usage.fieldName ?? 'reference')} · line ${usage.line}</span>
      </button>`;
    })
    .join('');

  return `<article class="details">
    <h2>${escapeHtml(group.names.join(' · '))}</h2>
    <p class="detail-head">${statusPill(group)}
      ${group.copies.some((copy) => copy.certFilePath)
        ? `<button class="toolbar-button open-group-file" data-id="${escapeHtml(group.id)}" data-which="cert">Open PEM file</button>`
        : ''}
      ${group.copies.some((copy) => copy.keyFilePath)
        ? `<button class="toolbar-button open-group-file" data-id="${escapeHtml(group.id)}" data-which="key">Open key file</button>`
        : ''}
      <button class="toolbar-button open-group-file" data-id="${escapeHtml(group.id)}" data-which="yaml">Open YAML</button>
      ${group.copies.some((copy) => copy.certFilePath)
        ? `<button class="toolbar-button open-group-file" data-id="${escapeHtml(group.id)}" data-which="reveal">Reveal in Explorer</button>`
        : ''}
    </p>
    ${sameNameNotice}
    ${errors}
    ${certificateTable}
    <h3>Found in ${projectCount(group)} project${projectCount(group) === 1 ? '' : 's'}</h3>
    <table class="copies"><thead><tr><th>Project</th><th>Store</th><th>Name</th><th>Private key</th><th>Used</th><th></th></tr></thead>
    <tbody>${copyRows}</tbody></table>
    <h3>Used by</h3>
    <div class="usage-list">${usageRows || '<p class="empty-usage">No references to this certificate were found in policies or ENV values.</p>'}</div>
    ${info ? `<details class="pem"><summary>PEM</summary><button id="copyPem" class="toolbar-button">Copy PEM</button><pre id="pemText">${escapeHtml(info.pem)}</pre></details>` : ''}
  </article>`;
}

function matrixCell(group: CertificateGroup, projectId: string): string {
  const copies = group.copies.filter((copy) => copy.projectId === projectId);
  if (copies.length === 0) {
    return '<td class="cell empty"></td>';
  }
  const where = copies.map((copy) => (copy.location.kind === 'env' ? copy.location.stage : 'store'));
  const hasKey = copies.some((copy) => copy.privateKey === 'matches');
  const keyProblem = copies.some((copy) => copy.privateKey === 'mismatch' || copy.privateKey === 'unreadable');
  const title = copies
    .map((copy) => `${copy.name} · ${locationLabel(copy)} · private key: ${KEY_LABELS[copy.privateKey]}`)
    .join('\n');
  return `<td class="cell" title="${escapeHtml(title)}"><span class="dot status-${group.status}"></span>${escapeHtml(
    where.join(', '),
  )}${hasKey ? ' <span class="badge">key</span>' : ''}${keyProblem ? ' <span class="badge warn">key!</span>' : ''}</td>`;
}

function renderMatrix(session: CertificateSession, groups: CertificateGroup[], selectedId: string): string {
  const projects = session.projects.filter((project) =>
    groups.some((group) => group.copies.some((copy) => copy.projectId === project.id)),
  );
  const header = projects
    .map((project) => `<th class="project-col" title="${escapeHtml(project.displayName)}"><span>${escapeHtml(project.displayName)}</span></th>`)
    .join('');
  const body = groups
    .map(
      (group) => `<tr class="matrix-row${group.id === selectedId ? ' selected' : ''}" data-id="${escapeHtml(group.id)}">
        <th class="matrix-name"><span class="dot status-${group.status}"></span>${escapeHtml(group.names.join(' · '))}
          <span class="cert-meta">${escapeHtml(statusText(group))}</span></th>
        ${projects.map((project) => matrixCell(group, project.id)).join('')}
      </tr>`,
    )
    .join('');
  return `<div class="matrix-wrap"><table class="matrix">
    <thead><tr><th class="matrix-name">Certificate</th>${header}</tr></thead>
    <tbody>${body}</tbody>
  </table>
  <p class="legend">Each cell says where the certificate sits in that project: <em>store</em> is the project's own Certificate Store, a stage name is that stage's ENV Certificate Store. <span class="badge">key</span> means a matching private key is there. Click a row to see its details.</p></div>`;
}

function styles(): string {
  return `<style>
    * { box-sizing: border-box; }
    body { margin: 0; height: 100vh; overflow: hidden; display: flex; flex-direction: column;
      color: var(--vscode-foreground); background: var(--vscode-editor-background);
      font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); }
    header { display: flex; align-items: center; gap: 10px; padding: 8px 12px; flex-wrap: wrap;
      border-bottom: 1px solid var(--vscode-panel-border); }
    .title { font-weight: 600; }
    .project-label, .summary { opacity: 0.75; }
    .scope-toggle { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; white-space: nowrap; }
    #search { flex: 1; min-width: 140px; max-width: 360px; margin-left: auto; padding: 4px 7px;
      color: var(--vscode-input-foreground); background: var(--vscode-input-background);
      border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); }
    select { color: var(--vscode-dropdown-foreground); background: var(--vscode-dropdown-background);
      border: 1px solid var(--vscode-dropdown-border, var(--vscode-panel-border)); padding: 3px; }
    button { color: var(--vscode-button-secondaryForeground, var(--vscode-foreground));
      background: var(--vscode-button-secondaryBackground, transparent);
      border: 1px solid var(--vscode-panel-border); border-radius: 3px; cursor: pointer; }
    .toolbar-button { padding: 4px 10px; }
    .view-toggle button.active { color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
    .banner { padding: 6px 12px; max-height: 100px; overflow: auto; border-bottom: 1px solid var(--vscode-panel-border);
      background: var(--vscode-inputValidation-warningBackground); }
    main { display: grid; grid-template-columns: minmax(240px, 34%) 1fr; flex: 1; min-height: 0; }
    main.matrix-view { display: block; overflow: auto; }
    .inventory { overflow: auto; padding: 8px; border-right: 1px solid var(--vscode-panel-border); }
    .cert-group h2 { margin: 10px 6px 5px; font-size: 12px; text-transform: uppercase; opacity: 0.75; }
    .cert-row, .usage-row { display: flex; width: 100%; padding: 7px 8px; margin-bottom: 3px; text-align: left;
      flex-direction: column; gap: 2px; }
    .cert-row.selected, .matrix-row.selected { color: var(--vscode-list-activeSelectionForeground);
      background: var(--vscode-list-activeSelectionBackground); border-color: var(--vscode-focusBorder); }
    .cert-name { font-weight: 600; display: flex; align-items: center; gap: 6px; }
    .cert-meta { opacity: 0.72; font-size: 11px; font-weight: normal; }
    .warn-text { color: var(--vscode-editorWarning-foreground); }
    .dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; flex: none; margin-right: 5px; }
    .dot.status-valid { background: var(--vscode-testing-iconPassed, #3fb950); }
    .dot.status-expiring, .dot.status-notYetValid { background: var(--vscode-editorWarning-foreground, #d29922); }
    .dot.status-expired, .dot.status-unreadable { background: var(--vscode-errorForeground, #f85149); }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 12px; border: 1px solid currentColor; }
    .pill.status-valid { color: var(--vscode-testing-iconPassed, #3fb950); }
    .pill.status-expiring, .pill.status-notYetValid { color: var(--vscode-editorWarning-foreground, #d29922); }
    .pill.status-expired, .pill.status-unreadable { color: var(--vscode-errorForeground, #f85149); }
    .detail-pane { overflow: auto; padding: 16px; }
    .details h2 { margin: 0 0 6px; }
    .detail-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .details h3 { margin: 20px 0 8px; font-size: 13px; }
    .notice { margin: 8px 0; padding: 6px 10px; border-left: 3px solid var(--vscode-editorWarning-foreground);
      background: var(--vscode-inputValidation-warningBackground); }
    .notice .link { display: block; margin-top: 4px; border: 0; background: none; padding: 0; text-align: left;
      color: var(--vscode-textLink-foreground); }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 5px 7px; border-bottom: 1px solid var(--vscode-panel-border); text-align: left; vertical-align: top; }
    .props th { width: 160px; font-weight: 600; }
    .copies thead th { font-size: 12px; opacity: 0.8; }
    .mono { font-family: var(--vscode-editor-font-family); font-size: 12px; word-break: break-all; }
    .actions { white-space: nowrap; }
    .actions button { padding: 1px 6px; font-size: 11px; }
    .pem pre { font-family: var(--vscode-editor-font-family); font-size: 11px; white-space: pre-wrap; word-break: break-all; }
    .pem summary { cursor: pointer; margin: 18px 0 8px; font-weight: 600; }
    .empty-state, .empty-usage { opacity: 0.75; }
    .empty-state { margin: 32px auto; max-width: 520px; }
    .matrix-wrap { padding: 8px 12px; }
    .matrix { width: auto; min-width: 100%; }
    .matrix th, .matrix td { white-space: nowrap; font-size: 12px; }
    .matrix .matrix-name { position: sticky; left: 0; background: var(--vscode-editor-background); min-width: 220px;
      font-weight: 600; }
    .matrix .matrix-name .cert-meta { display: block; }
    .matrix-row { cursor: pointer; }
    .matrix-row:hover td, .matrix-row:hover th { background: var(--vscode-list-hoverBackground); }
    .matrix-row.selected th { background: var(--vscode-list-activeSelectionBackground); }
    .cell.empty { opacity: 0.3; }
    .badge { display: inline-block; padding: 0 4px; border-radius: 3px; font-size: 10px;
      border: 1px solid var(--vscode-panel-border); }
    .badge.warn { color: var(--vscode-editorWarning-foreground); border-color: currentColor; }
    .legend { opacity: 0.75; font-size: 12px; }
  </style>`;
}

export function renderCertificateBrowserHtml(
  session: CertificateSession,
  state: CertificatePanelState,
): string {
  const filtered = filterCertificateGroups(session.groups, state.query, state.statusFilter);
  const selected = filtered.find((group) => group.id === state.selectedId) ?? filtered[0];
  const selectedId = selected?.id ?? '';
  const emptyCopy =
    session.groups.length === 0
      ? 'No certificates found. Certificates are read from each project\'s "Environment Configuration/Certificate Store" and from ENV/&lt;stage&gt;/Certificate Store next to it.'
      : 'No certificates match.';

  const attention = session.groups.filter(groupNeedsAttention).length;
  const summary = `${session.groups.length} certificate${session.groups.length === 1 ? '' : 's'} in ${session.projects.length} project${session.projects.length === 1 ? '' : 's'}${
    attention ? ` · ${attention} need${attention === 1 ? 's' : ''} attention` : ''
  }`;

  let mainHtml: string;
  if (state.view === 'matrix') {
    mainHtml = `<main class="matrix-view" data-selected-id="${escapeHtml(selectedId)}">${
      filtered.length ? renderMatrix(session, filtered, selectedId) : `<p class="empty-state">${emptyCopy}</p>`
    }</main>`;
  } else {
    mainHtml = `<main data-selected-id="${escapeHtml(selectedId)}">
      <nav class="inventory" aria-label="Certificates">${
        filtered.length ? renderInventory(filtered, selectedId) : `<p class="empty-state">${emptyCopy}</p>`
      }</nav>
      <section class="detail-pane">${selected ? renderDetails(session, selected) : ''}</section>
    </main>`;
  }

  const banner = session.warnings.length
    ? `<div class="banner">${escapeHtml(session.warnings.join(' · '))}</div>`
    : '';
  const selectionStart = Number.isFinite(state.searchSelectionStart)
    ? Math.max(0, Math.trunc(state.searchSelectionStart as number))
    : state.query.length;
  const selectionEnd = Number.isFinite(state.searchSelectionEnd)
    ? Math.max(selectionStart, Math.trunc(state.searchSelectionEnd as number))
    : selectionStart;
  const restoreSearch = state.restoreSearchFocus
    ? `search.focus({ preventScroll: true }); search.setSelectionRange(${selectionStart}, ${selectionEnd});`
    : '';
  const inventoryScroll = Number.isFinite(state.inventoryScrollTop) ? Math.trunc(state.inventoryScrollTop as number) : 0;
  const detailScroll = Number.isFinite(state.detailScrollTop) ? Math.trunc(state.detailScrollTop as number) : 0;
  const filterOptions = FILTER_LABELS.map(
    ([value, label]) =>
      `<option value="${value}"${value === state.statusFilter ? ' selected' : ''}>${escapeHtml(label)}</option>`,
  ).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline' ${escapeHtml(state.cspSource)}; script-src 'nonce-${escapeHtml(state.nonce)}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  ${styles()}
</head>
<body>
  <header>
    <span class="title">Certificates</span>
    <span class="project-label">${escapeHtml(session.projectLabel)}</span>
    <span class="summary">${escapeHtml(summary)}</span>
    <label class="scope-toggle"><input id="allProjects" type="checkbox"${session.inventoryScope === 'allProjects' ? ' checked' : ''} /> All projects</label>
    <input id="search" type="search" aria-label="Search certificates" placeholder="Search name, subject, fingerprint, project" value="${escapeHtml(state.query)}" />
    <select id="statusFilter" aria-label="Filter by state">${filterOptions}</select>
    <span class="view-toggle">
      <button class="toolbar-button${state.view === 'list' ? ' active' : ''}" data-view="list">List</button>
      <button class="toolbar-button${state.view === 'matrix' ? ' active' : ''}" data-view="matrix">Matrix</button>
    </span>
    <button id="refresh" class="toolbar-button">Refresh</button>
  </header>
  ${banner}
  ${mainHtml}
  <script nonce="${escapeHtml(state.nonce)}">
    const vscode = acquireVsCodeApi();
    const search = document.getElementById('search');
    const inventory = document.querySelector('.inventory') || document.querySelector('main.matrix-view');
    const detail = document.querySelector('.detail-pane');
    if (inventory) { inventory.scrollTop = ${inventoryScroll}; }
    if (detail) { detail.scrollTop = ${detailScroll}; }
    ${restoreSearch}
    function scrolls() {
      return { inventoryScrollTop: inventory ? inventory.scrollTop : 0, detailScrollTop: detail ? detail.scrollTop : 0 };
    }
    let searchTimer;
    search.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        vscode.postMessage(Object.assign({ type: 'search', query: search.value,
          selectionStart: search.selectionStart, selectionEnd: search.selectionEnd }, scrolls()));
      }, 300);
    });
    document.getElementById('statusFilter').addEventListener('change', (event) => {
      vscode.postMessage({ type: 'setStatusFilter', filter: event.target.value });
    });
    document.querySelectorAll('[data-view]').forEach((button) => {
      button.addEventListener('click', () => vscode.postMessage({ type: 'setView', view: button.getAttribute('data-view') }));
    });
    document.getElementById('refresh').addEventListener('click', () => {
      vscode.postMessage(Object.assign({ type: 'refresh' }, scrolls()));
    });
    document.getElementById('allProjects').addEventListener('change', (event) => {
      vscode.postMessage({ type: 'setInventoryScope', scope: event.target.checked ? 'allProjects' : 'inScope' });
    });
    document.querySelectorAll('.cert-row, .select-group').forEach((element) => {
      element.addEventListener('click', () => {
        vscode.postMessage(Object.assign({ type: 'select', groupId: element.getAttribute('data-id') }, scrolls()));
      });
    });
    document.querySelectorAll('.matrix-row').forEach((element) => {
      element.addEventListener('click', () => {
        vscode.postMessage({ type: 'select', groupId: element.getAttribute('data-id'), view: 'list', inventoryScrollTop: 0, detailScrollTop: 0 });
      });
    });
    document.querySelectorAll('.open-file').forEach((element) => {
      element.addEventListener('click', () => {
        vscode.postMessage({ type: 'openFile', copyId: element.getAttribute('data-copy'), which: element.getAttribute('data-which') });
      });
    });
    document.querySelectorAll('.open-group-file').forEach((element) => {
      element.addEventListener('click', () => {
        vscode.postMessage({ type: 'openGroupFile', groupId: element.getAttribute('data-id'), which: element.getAttribute('data-which') });
      });
    });
    document.querySelectorAll('.usage-row').forEach((element) => {
      element.addEventListener('click', () => {
        vscode.postMessage({ type: 'openUsage', usageIndex: Number(element.getAttribute('data-usage')) });
      });
    });
    const copyPem = document.getElementById('copyPem');
    if (copyPem) {
      copyPem.addEventListener('click', () => {
        const text = document.getElementById('pemText').textContent;
        vscode.postMessage({ type: 'copyText', text });
      });
    }
  </script>
</body>
</html>`;
}
