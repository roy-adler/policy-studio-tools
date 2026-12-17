/** Default width (px) of the policy tree pane. */
export const DEFAULT_TREE_WIDTH = 260;
/** Narrowest the policy tree pane may be dragged (px). */
export const MIN_TREE_WIDTH = 160;

/** A stored tree width as a whole number of px, or the default when it is not usable. */
export function normalizeTreeWidth(value: unknown): number {
  const width = typeof value === 'number' ? Math.round(value) : NaN;
  if (!Number.isFinite(width)) {
    return DEFAULT_TREE_WIDTH;
  }
  return Math.max(MIN_TREE_WIDTH, Math.min(width, 4000));
}

export interface FlowPanelHtmlOptions {
  /** Starting width of the policy tree pane, e.g. the width last chosen in another panel. */
  treeWidth?: number;
}

export function getFlowPanelHtml(nonce: string, options: FlowPanelHtmlOptions = {}): string {
  const treeWidth = normalizeTreeWidth(options.treeWidth ?? DEFAULT_TREE_WIDTH);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
    :root {
      --success-color: var(--vscode-charts-green, #2da44e);
      --failure-color: var(--vscode-charts-red, #d1242f);
    }
    body {
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      color: var(--vscode-foreground);
      background: var(--vscode-editor-background);
      margin: 0;
      display: flex;
      flex-direction: row;
      height: 100vh;
      overflow: hidden;
    }
    #main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    #tree-pane {
      flex: none;
      width: ${treeWidth}px;
      min-width: ${MIN_TREE_WIDTH}px;
      display: flex;
      flex-direction: column;
      background: var(--vscode-sideBar-background, var(--vscode-editor-background));
    }
    body.tree-collapsed #tree-pane, body.tree-collapsed #tree-splitter { display: none; }
    #tree-splitter {
      flex: none;
      width: 5px;
      margin-left: -2px;
      margin-right: -2px;
      position: relative;
      z-index: 2;
      cursor: col-resize;
      background: linear-gradient(to right, transparent 2px, var(--vscode-panel-border) 2px, var(--vscode-panel-border) 3px, transparent 3px);
    }
    #tree-splitter:hover, #tree-splitter:focus-visible, body.tree-resizing #tree-splitter {
      background: var(--vscode-sash-hoverBorder, var(--vscode-focusBorder, #0969da));
      outline: none;
    }
    body.tree-resizing { cursor: col-resize; user-select: none; }
    .tree-head { display: flex; gap: 4px; padding: 8px; border-bottom: 1px solid var(--vscode-panel-border); align-items: center; }
    .tree-head .tree-title { font-weight: 600; font-size: 11px; text-transform: uppercase; opacity: 0.8; margin-right: auto; }
    #tree-filter {
      width: 100%;
      box-sizing: border-box;
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      border: 1px solid var(--vscode-input-border, var(--vscode-panel-border));
      border-radius: 3px;
      padding: 3px 8px;
      font-size: 12px;
    }
    .tree-filter-row { padding: 6px 8px; }
    #tree { flex: 1; overflow: auto; padding: 2px 0 8px; font-size: 13px; }
    #tree ul { list-style: none; margin: 0; padding: 0; }
    #tree .row {
      display: flex; align-items: center; gap: 4px;
      padding: 2px 8px 2px calc(8px + var(--depth, 0) * 12px);
      cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      border: 1px solid transparent;
    }
    #tree .row:hover { background: var(--vscode-list-hoverBackground); }
    #tree .row:focus { outline: none; border-color: var(--vscode-focusBorder); }
    #tree .row.selected {
      background: var(--vscode-list-activeSelectionBackground);
      color: var(--vscode-list-activeSelectionForeground);
    }
    #tree .twisty { width: 12px; flex: none; text-align: center; opacity: 0.8; font-size: 10px; }
    #tree .icon { flex: none; opacity: 0.8; font-size: 11px; }
    #tree .label { overflow: hidden; text-overflow: ellipsis; }
    #tree li.collapsed > ul { display: none; }
    #tree-message { padding: 8px 12px; opacity: 0.75; font-size: 12px; }
    .icon-button {
      background: transparent;
      color: var(--vscode-foreground);
      border: 1px solid transparent;
      border-radius: 3px;
      padding: 0 6px;
      cursor: pointer;
      font-size: 13px;
      line-height: 20px;
    }
    .icon-button:hover { background: var(--vscode-toolbar-hoverBackground, rgba(128,128,128,0.2)); }
    header {
      padding: 8px 12px;
      border-bottom: 1px solid var(--vscode-panel-border);
      display: flex;
      align-items: center;
      gap: 12px;
      flex: none;
    }
    header .title { font-weight: 600; }
    header .project { opacity: 0.75; font-size: 12px; }
    header button {
      background: var(--vscode-button-secondaryBackground, transparent);
      color: var(--vscode-button-secondaryForeground, var(--vscode-foreground));
      border: 1px solid var(--vscode-panel-border);
      border-radius: 3px;
      padding: 2px 8px;
      cursor: pointer;
      font-size: 12px;
    }
    #flow-search {
      margin-left: auto;
      width: 220px;
      max-width: 40%;
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      border: 1px solid var(--vscode-input-border, var(--vscode-panel-border));
      border-radius: 3px;
      padding: 3px 8px;
      font-size: 12px;
    }
    #flow-search-count { opacity: 0.7; font-size: 11px; }
    .node.search-match rect { stroke: var(--vscode-focusBorder, #0969da); stroke-width: 3; }
    .node.search-dim, .edge.search-dim { opacity: 0.2; }
    #banner {
      display: none;
      padding: 6px 12px;
      font-size: 12px;
      background: var(--vscode-inputValidation-warningBackground, #fff3cd);
      border-bottom: 1px solid var(--vscode-inputValidation-warningBorder, #ffec99);
      color: var(--vscode-inputValidation-warningForeground, inherit);
      flex: none;
    }
    #canvas { flex: 1; overflow: hidden; cursor: grab; }
    #canvas.panning { cursor: grabbing; }
    #empty {
      display: none;
      padding: 24px;
      opacity: 0.8;
    }
    svg { width: 100%; height: 100%; }
    .node rect {
      fill: var(--vscode-editorWidget-background, #f6f8fa);
      stroke: var(--vscode-panel-border, #d0d7de);
      stroke-width: 1.5;
      rx: 6;
    }
    .node { cursor: pointer; }
    .node:hover rect { stroke: var(--vscode-focusBorder, #0969da); }
    .node.start rect { stroke: var(--vscode-focusBorder, #0969da); stroke-width: 2.5; }
    .node.unreachable { opacity: 0.5; }
    .node.missing rect { stroke-dasharray: 5 4; stroke: var(--failure-color); }
    .node text { fill: var(--vscode-foreground); font-size: 12px; pointer-events: none; }
    .node .type { font-size: 10px; opacity: 0.7; }
    .node .badge { font-size: 10px; font-weight: 700; }
    .node .ref-link { font-size: 10px; fill: var(--vscode-textLink-foreground); cursor: pointer; pointer-events: all; }
    .edge.success { stroke: var(--success-color); }
    .edge.failure { stroke: var(--failure-color); stroke-dasharray: 7 4; }
    .edge.dangling { opacity: 0.7; }
    .edge { stroke-width: 2; fill: none; }
    .node.problem-error rect { stroke: var(--vscode-errorForeground, #f14c4c); stroke-width: 2.5; }
    .node.problem-warning rect { stroke: var(--vscode-editorWarning-foreground, #cca700); stroke-width: 2.5; }
    .node .problem-badge { font-size: 13px; font-weight: 700; }
    .node.problem-error .problem-badge { fill: var(--vscode-errorForeground, #f14c4c); }
    .node.problem-warning .problem-badge { fill: var(--vscode-editorWarning-foreground, #cca700); }
    .node.problem-focus rect { stroke: var(--vscode-focusBorder, #0969da); stroke-width: 4; }
    .edge.loop { stroke-width: 2.5; }
    #problems {
      display: none;
      flex: none;
      max-height: 30vh;
      overflow: auto;
      font-size: 12px;
      border-bottom: 1px solid var(--vscode-panel-border);
      background: var(--vscode-editorWidget-background, transparent);
    }
    #problems-head {
      display: flex; gap: 10px; align-items: center;
      padding: 5px 12px; cursor: pointer; user-select: none; font-weight: 600;
    }
    #problems.collapsed #problems-list { display: none; }
    #problems-list { list-style: none; margin: 0; padding: 0 0 4px; }
    #problems-list li { padding: 3px 12px 3px 28px; cursor: pointer; display: flex; gap: 6px; }
    #problems-list li:hover { background: var(--vscode-list-hoverBackground); }
    .sev-error { color: var(--vscode-errorForeground, #f14c4c); }
    .sev-warning { color: var(--vscode-editorWarning-foreground, #cca700); }
    #tree .icon.sev-error, #tree .icon.sev-warning { opacity: 1; }
    #tree .count { margin-left: auto; font-size: 10px; padding: 0 5px; border-radius: 8px; flex: none;
      background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
    #tree .count.sev-error { background: var(--vscode-errorForeground, #f14c4c); color: var(--vscode-editor-background, #fff); }
    #tree .count.sev-warning { background: var(--vscode-editorWarning-foreground, #cca700); color: var(--vscode-editor-background, #000); }
    .icon-button.active { background: var(--vscode-toolbar-activeBackground, rgba(128,128,128,0.35)); border-color: var(--vscode-focusBorder); }
    .terminal-bar { stroke: var(--vscode-foreground); stroke-width: 3; opacity: 0.6; }
    footer {
      flex: none;
      border-top: 1px solid var(--vscode-panel-border);
      padding: 6px 12px;
      font-size: 11px;
      display: flex;
      gap: 16px;
      align-items: center;
      flex-wrap: wrap;
    }
    .legend-item { display: inline-flex; align-items: center; gap: 5px; }
    .legend-line { display: inline-block; width: 22px; height: 0; border-top: 2px solid; }
    .legend-line.success { border-color: var(--success-color); }
    .legend-line.failure { border-color: var(--failure-color); border-top-style: dashed; }
    .legend-box { display: inline-block; width: 14px; height: 10px; border: 1.5px solid; border-radius: 2px; }
    .legend-box.start { border-color: var(--vscode-focusBorder, #0969da); border-width: 2px; }
    .legend-box.missing { border-color: var(--failure-color); border-style: dashed; }
    .legend-box.unreachable { border-color: var(--vscode-panel-border); opacity: 0.5; }
    .legend-box.problem { border-color: var(--vscode-errorForeground, #f14c4c); border-width: 2px; }
  </style>
</head>
<body>
  <aside id="tree-pane" aria-label="Policies">
    <div class="tree-head">
      <span class="tree-title">Policies</span>
      <button class="icon-button" id="tree-faulty" title="Show only policies with problems" aria-pressed="false">&#x26a0;</button>
      <button class="icon-button" id="tree-refresh" title="Reload policies">&#x21bb;</button>
      <button class="icon-button" id="tree-hide" title="Hide policy tree">&laquo;</button>
    </div>
    <div class="tree-filter-row">
      <input id="tree-filter" type="search" aria-label="Filter policies" placeholder="Filter policies…" />
    </div>
    <div id="tree" role="tree"></div>
    <div id="tree-message"></div>
  </aside>
  <div id="tree-splitter" role="separator" aria-orientation="vertical" aria-controls="tree-pane" aria-label="Resize policy tree" tabindex="0" title="Drag to resize (double-click to reset)" aria-valuenow="${treeWidth}" aria-valuemin="${MIN_TREE_WIDTH}"></div>
  <div id="main">
  <header>
    <button class="icon-button" id="tree-show" title="Show policy tree" style="display:none">&raquo;</button>
    <span class="title" id="title"></span>
    <span class="project" id="project"></span>
    <input id="flow-search" type="search" aria-label="Search filters" placeholder="Search filters…" />
    <span id="flow-search-count"></span>
    <button id="fit">Fit to screen</button>
  </header>
  <div id="banner"></div>
  <div id="problems" class="collapsed">
    <div id="problems-head" role="button" tabindex="0" aria-expanded="false"></div>
    <ul id="problems-list"></ul>
  </div>
  <div id="empty"></div>
  <div id="canvas">
    <svg id="svg">
      <defs>
        <marker id="arrow-success" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--success-color)"/>
        </marker>
        <marker id="arrow-failure" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 L 3 5 z" fill="var(--failure-color)"/>
        </marker>
      </defs>
      <g id="viewport"></g>
    </svg>
  </div>
  <footer>
    <span class="legend-item"><span class="legend-line success"></span>Success path</span>
    <span class="legend-item"><span class="legend-line failure"></span>Failure path</span>
    <span class="legend-item"><span class="legend-box start"></span>Start filter</span>
    <span class="legend-item"><span class="legend-box missing"></span>Missing target</span>
    <span class="legend-item"><span class="legend-box unreachable"></span>Unreachable</span>
    <span class="legend-item"><span class="legend-box problem"></span>Filter with a problem</span>
  </footer>
  </div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const NODE_W = 180;
    const NODE_H = 56;

    /** Squeezes an SVG text horizontally when it is wider than \`room\`. */
    function fitText(textEl, room) {
      let length = 0;
      try { length = textEl.getComputedTextLength(); } catch { return; }
      if (length > room && room > 0) {
        textEl.setAttribute('textLength', String(room));
        textEl.setAttribute('lengthAdjust', 'spacingAndGlyphs');
      }
    }
    const SVG_NS = 'http://www.w3.org/2000/svg';

    const viewport = document.getElementById('viewport');
    const canvas = document.getElementById('canvas');
    const banner = document.getElementById('banner');
    const emptyEl = document.getElementById('empty');

    let transform = { x: 0, y: 0, scale: 1 };
    let lastNodeKey = '';
    let contentSize = { width: 0, height: 0 };

    function applyTransform() {
      viewport.setAttribute(
        'transform',
        'translate(' + transform.x + ',' + transform.y + ') scale(' + transform.scale + ')'
      );
    }

    function fitToScreen() {
      const rect = canvas.getBoundingClientRect();
      if (contentSize.width === 0 || contentSize.height === 0) return;
      const scale = Math.min(
        rect.width / contentSize.width,
        rect.height / contentSize.height,
        1.5
      );
      transform = {
        scale,
        x: (rect.width - contentSize.width * scale) / 2,
        y: (rect.height - contentSize.height * scale) / 2,
      };
      applyTransform();
    }

    document.getElementById('fit').addEventListener('click', fitToScreen);

    let panning = false;
    let panStart = { x: 0, y: 0 };
    canvas.addEventListener('mousedown', (e) => {
      panning = true;
      canvas.classList.add('panning');
      panStart = { x: e.clientX - transform.x, y: e.clientY - transform.y };
    });
    window.addEventListener('mousemove', (e) => {
      if (!panning) return;
      transform.x = e.clientX - panStart.x;
      transform.y = e.clientY - panStart.y;
      applyTransform();
    });
    window.addEventListener('mouseup', () => {
      panning = false;
      canvas.classList.remove('panning');
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      transform.x = mx - (mx - transform.x) * factor;
      transform.y = my - (my - transform.y) * factor;
      transform.scale *= factor;
      applyTransform();
    }, { passive: false });

    function el(tag, attrs, parent) {
      const node = document.createElementNS(SVG_NS, tag);
      for (const key in attrs) node.setAttribute(key, attrs[key]);
      if (parent) parent.appendChild(node);
      return node;
    }

    function render(data) {
      current = { projectId: data.projectId || '', circuitName: data.circuitName || '', absolutePath: data.absolutePath || '' };
      markSelected();
      document.getElementById('title').textContent = data.circuitName || 'Policy Flow';
      document.getElementById('project').textContent = data.projectDisplayName || '';

      if (data.banner) {
        banner.style.display = 'block';
        banner.textContent = data.banner;
      } else if (data.warnings && data.warnings.length > 0) {
        banner.style.display = 'block';
        banner.textContent = data.warnings.join(' ');
      } else {
        banner.style.display = 'none';
      }

      renderProblems(data.noSelection ? [] : (data.problems || []));
      viewport.innerHTML = '';

      if (data.noSelection) {
        emptyEl.style.display = 'block';
        emptyEl.textContent = 'Choose a policy from the tree on the left to see its flow.';
        lastNodeKey = '';
        return;
      }

      if (!data.nodes || data.nodes.length === 0) {
        emptyEl.style.display = 'block';
        emptyEl.textContent = data.banner ? '' : 'This policy contains no filters.';
        return;
      }
      emptyEl.style.display = 'none';

      const positions = data.positions;
      // The canvas width already includes the lanes for links back up (routeFlowEdges).
      contentSize = { width: data.width, height: data.height };

      // Edges below nodes.
      for (const edge of data.edges) {
        const from = positions[edge.from];
        const to = positions[edge.to];
        if (!from || !to) continue;

        // Geometry comes from routeFlowEdge (flowLayout.ts): forward edges go
        // bottom-to-top, edges back up run around the right and come down onto the target.
        if (!edge.path) continue;

        const path = el('path', {
          'data-from': edge.from,
          'data-to': edge.to,
          d: edge.path,
          class: 'edge ' + edge.kind + (edge.dangling ? ' dangling' : '') + (edge.inLoop ? ' loop' : ''),
          'marker-end': 'url(#arrow-' + edge.kind + ')',
        }, viewport);
        const title = document.createElementNS(SVG_NS, 'title');
        title.textContent = (edge.kind === 'success' ? 'Success path' : 'Failure path') +
          (edge.inLoop ? ' (part of a loop)' : '') + (edge.dangling ? ' to a missing filter' : '');
        path.appendChild(title);
      }

      for (const node of data.nodes) {
        const pos = positions[node.id];
        if (!pos) continue;

        const classes = ['node'];
        if (node.isStart) classes.push('start');
        if (!node.reachable) classes.push('unreachable');
        if (node.missing) classes.push('missing');
        if (node.problemSeverity) classes.push('problem-' + node.problemSeverity);

        const group = el('g', {
          'data-id': node.id,
          class: classes.join(' '),
          transform: 'translate(' + pos.x + ',' + pos.y + ')',
        }, viewport);
        group.setAttribute(
          'data-search',
          [node.name, node.filterType || '', node.circuitLabel || '', node.circuitRef || ''].join(' ').toLowerCase()
        );

        // Each box is sized to its filter name by the layout (nodeSize.ts).
        const w = pos.width || NODE_W;
        el('rect', { width: w, height: NODE_H, rx: 6 }, group);

        const name = el('text', { x: 10, y: 22 }, group);
        name.textContent = node.name;

        const typeText = el('text', { x: 10, y: 40, class: 'type' }, group);
        typeText.textContent = node.missing
          ? 'Missing filter'
          : (node.filterType || 'Filter') + (!node.reachable ? ' · unreachable' : '');

        if (node.isStart) {
          const badge = el('text', { x: w - 42, y: 16, class: 'badge' }, group);
          badge.textContent = 'START';
        }

        if (node.problemSeverity) {
          const mark = el('text', { x: w - 16, y: node.isStart ? 34 : 18, class: 'problem-badge' }, group);
          mark.textContent = node.problemSeverity === 'error' ? '✖' : '⚠';
        }

        if (node.isTerminal && !node.missing) {
          el('line', {
            x1: 24, y1: NODE_H + 6, x2: w - 24, y2: NODE_H + 6,
            class: 'terminal-bar',
          }, group);
        }

        if (node.circuitRef) {
          const ref = el('text', { x: 10, y: 52, class: 'ref-link' }, group);
          ref.textContent = '↗ Open ' + (node.circuitLabel || node.circuitRef);
          fitText(ref, w - 20);
          ref.addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ type: 'openCircuit', circuitName: node.circuitRef });
          });
          ref.addEventListener('dblclick', (e) => e.stopPropagation());
        }

        // The layout estimates text widths; if a name (or a very long one past
        // the widest box) still doesn't fit, squeeze it rather than cut it off.
        const nameRoom = w - 20 - (node.isStart ? 46 : node.problemSeverity ? 22 : 0);
        fitText(name, nameRoom);
        fitText(typeText, w - 20 - (node.isStart && node.problemSeverity ? 22 : 0));

        const tooltip = document.createElementNS(SVG_NS, 'title');
        tooltip.textContent = node.missing
          ? "Link target '" + node.name + "' is not defined in this circuit"
          : node.name + (node.filterType ? ' (' + node.filterType + ')' : '');
        if (node.problems && node.problems.length > 0) {
          tooltip.textContent += '\\n' + node.problems.map((m) => '• ' + m).join('\\n');
        }
        group.appendChild(tooltip);

        if (!node.missing) {
          group.addEventListener('click', () => {
            vscode.postMessage({ type: 'openFilter', nodeId: node.id });
          });
        }
        if (node.circuitRef) {
          // Delegation filter (CircuitDelegateFilter): double-click opens the
          // called policy's flow in its own tab, like the "↗ Open" link.
          group.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            vscode.postMessage({ type: 'openCircuit', circuitName: node.circuitRef });
          });
          tooltip.textContent += '\\nCalls policy ' + node.circuitRef + ' (double-click to open its flow)';
        }
      }

      applyFlowSearch();

      const nodeKey = data.nodes.map((n) => n.id).sort().join('|');
      if (nodeKey !== lastNodeKey) {
        lastNodeKey = nodeKey;
        fitToScreen();
      }
    }

    // ---- Problems list -----------------------------------------------------
    const problemsEl = document.getElementById('problems');
    const problemsHead = document.getElementById('problems-head');
    const problemsList = document.getElementById('problems-list');
    let problemsKey = '';

    function toggleProblems(open) {
      problemsEl.classList.toggle('collapsed', !open);
      problemsHead.setAttribute('aria-expanded', String(open));
      problemsHead.querySelector('.chevron').textContent = open ? '▾' : '▸';
    }
    problemsHead.addEventListener('click', () => toggleProblems(problemsEl.classList.contains('collapsed')));
    problemsHead.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); problemsHead.click(); }
    });

    function focusFilters(names) {
      const wanted = new Set(names);
      let first;
      viewport.querySelectorAll('g.node').forEach((group) => {
        const id = group.getAttribute('data-id') || '';
        const name = id.replace(/#\\d+$/, '');
        const hit = wanted.has(id) || wanted.has(name);
        group.classList.toggle('problem-focus', hit);
        if (hit && !first) first = group;
      });
      if (!first) return;
      const box = first.getBBox();
      const match = /translate\\(([-\\d.]+),([-\\d.]+)\\)/.exec(first.getAttribute('transform') || '');
      if (!match) return;
      const rect = canvas.getBoundingClientRect();
      transform.x = rect.width / 2 - (Number(match[1]) + box.width / 2) * transform.scale;
      transform.y = rect.height / 2 - (Number(match[2]) + box.height / 2) * transform.scale;
      applyTransform();
    }

    function renderProblems(problems) {
      if (problems.length === 0) {
        problemsEl.style.display = 'none';
        problemsKey = '';
        return;
      }
      problemsEl.style.display = 'block';
      const errors = problems.filter((p) => p.severity === 'error').length;
      const warnings = problems.length - errors;
      const parts = [];
      if (errors) parts.push('<span class="sev-error">✖ ' + errors + ' error' + (errors === 1 ? '' : 's') + '</span>');
      if (warnings) parts.push('<span class="sev-warning">⚠ ' + warnings + ' warning' + (warnings === 1 ? '' : 's') + '</span>');
      problemsHead.innerHTML = '<span class="chevron">▸</span>' + parts.join('') +
        '<span style="font-weight:400;opacity:0.7">This policy has problems. Click one to find it in the flow.</span>';
      problemsList.innerHTML = '';
      for (const problem of problems) {
        const li = document.createElement('li');
        const icon = document.createElement('span');
        icon.className = 'sev-' + problem.severity;
        icon.textContent = problem.severity === 'error' ? '✖' : '⚠';
        const text = document.createElement('span');
        text.textContent = problem.message;
        li.append(icon, text);
        li.addEventListener('click', () => focusFilters(problem.filters || []));
        problemsList.appendChild(li);
      }
      // Open the list when the policy (or its set of problems) changes.
      const key = current.projectId + '::' + current.circuitName + '::' + problems.map((p) => p.message).join('|');
      toggleProblems(key !== problemsKey ? true : !problemsEl.classList.contains('collapsed'));
      problemsKey = key;
    }

    const flowSearch = document.getElementById('flow-search');
    const flowSearchCount = document.getElementById('flow-search-count');

    function applyFlowSearch() {
      const needle = (flowSearch.value || '').trim().toLowerCase();
      const nodes = Array.from(viewport.querySelectorAll('g.node'));
      const matched = new Set();
      nodes.forEach((group) => {
        const match = !!needle && (group.getAttribute('data-search') || '').indexOf(needle) !== -1;
        if (match) matched.add(group.getAttribute('data-id'));
        group.classList.toggle('search-match', match);
        group.classList.toggle('search-dim', !!needle && !match);
      });
      viewport.querySelectorAll('path.edge').forEach((edge) => {
        const touches = matched.has(edge.getAttribute('data-from')) || matched.has(edge.getAttribute('data-to'));
        edge.classList.toggle('search-dim', !!needle && !touches);
      });
      flowSearchCount.textContent = needle ? matched.size + ' of ' + nodes.length + ' filters' : '';
    }

    flowSearch.addEventListener('input', applyFlowSearch);


    // ---- Policy tree -------------------------------------------------------
    const treeEl = document.getElementById('tree');
    const treeMessage = document.getElementById('tree-message');
    const treeFilter = document.getElementById('tree-filter');
    const saved = vscode.getState() || {};
    const expanded = new Set(saved.expanded || []);
    let treeData = [];
    let current = { projectId: '', circuitName: '', absolutePath: '' };
    let firstTree = !saved.expanded;
    let onlyFaulty = !!saved.onlyFaulty;
    const faultyButton = document.getElementById('tree-faulty');

    const treePane = document.getElementById('tree-pane');
    const treeSplitter = document.getElementById('tree-splitter');
    const DEFAULT_TREE_WIDTH = ${DEFAULT_TREE_WIDTH};
    const MIN_TREE_WIDTH = ${MIN_TREE_WIDTH};
    const MIN_FLOW_WIDTH = 240;
    // The width the user chose; the pane shows it clamped to the window.
    let treeWidth = typeof saved.treeWidth === 'number' ? saved.treeWidth : ${treeWidth};

    function saveState() {
      vscode.setState({
        expanded: Array.from(expanded),
        treeHidden: document.body.classList.contains('tree-collapsed'),
        onlyFaulty,
        treeWidth,
      });
    }

    function clampTreeWidth(width) {
      const max = Math.max(MIN_TREE_WIDTH, window.innerWidth - MIN_FLOW_WIDTH);
      return Math.round(Math.max(MIN_TREE_WIDTH, Math.min(width, max)));
    }

    function applyTreeWidth() {
      const shown = clampTreeWidth(treeWidth);
      treePane.style.width = shown + 'px';
      treeSplitter.setAttribute('aria-valuenow', String(shown));
      treeSplitter.setAttribute('aria-valuemax', String(clampTreeWidth(Infinity)));
    }

    function setTreeWidth(width, persist) {
      treeWidth = clampTreeWidth(width);
      applyTreeWidth();
      if (persist) {
        saveState();
        vscode.postMessage({ type: 'treeWidth', width: treeWidth });
      }
    }

    let resizeDrag = null;
    treeSplitter.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      treeSplitter.setPointerCapture(e.pointerId);
      resizeDrag = { startX: e.clientX, startWidth: treePane.getBoundingClientRect().width };
      document.body.classList.add('tree-resizing');
    });
    treeSplitter.addEventListener('pointermove', (e) => {
      if (!resizeDrag) return;
      setTreeWidth(resizeDrag.startWidth + e.clientX - resizeDrag.startX, false);
    });
    function endTreeResize() {
      if (!resizeDrag) return;
      resizeDrag = null;
      document.body.classList.remove('tree-resizing');
      setTreeWidth(treeWidth, true);
    }
    treeSplitter.addEventListener('pointerup', endTreeResize);
    treeSplitter.addEventListener('pointercancel', endTreeResize);
    treeSplitter.addEventListener('dblclick', () => setTreeWidth(DEFAULT_TREE_WIDTH, true));
    treeSplitter.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 50 : 10;
      if (e.key === 'ArrowLeft') setTreeWidth(clampTreeWidth(treeWidth) - step, true);
      else if (e.key === 'ArrowRight') setTreeWidth(clampTreeWidth(treeWidth) + step, true);
      else if (e.key === 'Home') setTreeWidth(MIN_TREE_WIDTH, true);
      else if (e.key === 'End') setTreeWidth(Infinity, true);
      else return;
      e.preventDefault();
    });
    window.addEventListener('resize', applyTreeWidth);
    applyTreeWidth();

    function setOnlyFaulty(value) {
      onlyFaulty = value;
      faultyButton.classList.toggle('active', value);
      faultyButton.setAttribute('aria-pressed', String(value));
      saveState();
      renderTree();
    }
    faultyButton.addEventListener('click', () => setOnlyFaulty(!onlyFaulty));
    faultyButton.classList.toggle('active', onlyFaulty);
    faultyButton.setAttribute('aria-pressed', String(onlyFaulty));

    function setTreeHidden(hidden) {
      document.body.classList.toggle('tree-collapsed', hidden);
      document.getElementById('tree-show').style.display = hidden ? '' : 'none';
      saveState();
    }
    document.getElementById('tree-hide').addEventListener('click', () => setTreeHidden(true));
    document.getElementById('tree-show').addEventListener('click', () => setTreeHidden(false));
    if (saved.treeHidden) setTreeHidden(true);
    document.getElementById('tree-refresh').addEventListener('click', () => {
      treeMessage.textContent = 'Reloading…';
      vscode.postMessage({ type: 'refreshTree' });
    });

    function leafKey(leaf) {
      return leaf.projectId + '::' + leaf.absolutePath + '::' + leaf.circuitName;
    }

    function isCurrent(leaf) {
      return leaf.projectId === current.projectId && leaf.circuitName === current.circuitName &&
        (!current.absolutePath || leaf.absolutePath === current.absolutePath);
    }

    // Returns the folder ids on the path to the current policy.
    function pathToCurrent(nodes, trail) {
      for (const node of nodes) {
        if (node.kind === 'policy') {
          if (isCurrent(node)) return trail;
        } else {
          const found = pathToCurrent(node.children, trail.concat(node.id));
          if (found) return found;
        }
      }
      return undefined;
    }

    function matches(node, needle) {
      if (!needle && !onlyFaulty) return true;
      if (node.kind === 'policy') {
        if (onlyFaulty && !node.problems) return false;
        return !needle || node.label.toLowerCase().indexOf(needle) !== -1;
      }
      return node.children.some((child) => matches(child, needle));
    }

    function countFaulty(nodes) {
      let total = 0;
      for (const node of nodes) {
        if (node.kind === 'policy') { if (node.problems) total += 1; }
        else total += countFaulty(node.children);
      }
      return total;
    }

    function renderTreeNodes(nodes, depth, needle, parent) {
      const ul = document.createElement('ul');
      if (depth === 0) ul.setAttribute('role', 'group');
      for (const node of nodes) {
        if (!matches(node, needle)) continue;
        const li = document.createElement('li');
        const row = document.createElement('div');
        row.className = 'row';
        row.tabIndex = -1;
        row.style.setProperty('--depth', String(depth));
        row.setAttribute('role', 'treeitem');
        const twisty = document.createElement('span');
        twisty.className = 'twisty';
        const icon = document.createElement('span');
        icon.className = 'icon';
        const label = document.createElement('span');
        label.className = 'label';
        label.textContent = node.label;

        if (node.kind === 'policy') {
          icon.textContent = '◇';
          row.title = node.filePath;
          if (node.problems) {
            const severity = node.problems.errors > 0 ? 'error' : 'warning';
            icon.textContent = severity === 'error' ? '✖' : '⚠';
            icon.classList.add('sev-' + severity);
            row.classList.add('faulty');
            row.title = node.filePath + '\\n' + node.problems.messages.map((m) => '• ' + m).join('\\n');
          }
          row.dataset.key = leafKey(node);
          if (isCurrent(node)) row.classList.add('selected');
          row.addEventListener('click', () => {
            vscode.postMessage({
              type: 'selectPolicy',
              projectId: node.projectId,
              circuitName: node.circuitName,
              absolutePath: node.absolutePath,
            });
          });
        } else {
          const open = !!needle || onlyFaulty || expanded.has(node.id);
          li.classList.toggle('collapsed', !open);
          row.setAttribute('aria-expanded', String(open));
          twisty.textContent = open ? '▾' : '▸';
          icon.textContent = node.kind === 'project' ? '▣' : '▢';
          row.addEventListener('click', () => {
            if (needle || onlyFaulty) return;
            if (expanded.has(node.id)) expanded.delete(node.id); else expanded.add(node.id);
            saveState();
            renderTree();
          });
        }
        row.append(twisty, icon, label);
        if (node.kind !== 'policy' && node.faulty) {
          const count = document.createElement('span');
          const severity = node.faulty.errors > 0 ? 'error' : 'warning';
          count.className = 'count sev-' + severity;
          count.textContent = String(node.faulty.errors + node.faulty.warnings);
          count.title = node.faulty.errors + ' polic' + (node.faulty.errors === 1 ? 'y' : 'ies') + ' with errors, ' +
            node.faulty.warnings + ' with warnings only';
          row.appendChild(count);
        }
        li.appendChild(row);
        if (node.kind !== 'policy') {
          li.appendChild(renderTreeNodes(node.children, depth + 1, needle));
        }
        ul.appendChild(li);
      }
      return ul;
    }

    function renderTree() {
      const needle = (treeFilter.value || '').trim().toLowerCase();
      treeEl.innerHTML = '';
      treeEl.appendChild(renderTreeNodes(treeData, 0, needle));
      const visible = treeEl.querySelectorAll('.row[data-key]').length;
      if (treeData.length === 0) {
        treeMessage.textContent = treeMessage.dataset.error || 'No policies found in this project.';
      } else if (onlyFaulty && visible === 0 && !needle) {
        treeMessage.textContent = 'No policy has problems.';
      } else if ((needle || onlyFaulty) && visible === 0) {
        treeMessage.textContent = 'No policy' + (onlyFaulty ? ' with problems' : '') + ' matches “' + treeFilter.value.trim() + '”.';
      } else if (onlyFaulty) {
        treeMessage.textContent = visible + ' polic' + (visible === 1 ? 'y has' : 'ies have') + ' problems.';
      } else {
        const faulty = countFaulty(treeData);
        treeMessage.textContent = faulty > 0
          ? faulty + ' polic' + (faulty === 1 ? 'y has' : 'ies have') + ' problems. Use ⚠ to show only those.'
          : '';
      }
    }

    function markSelected() {
      const trail = pathToCurrent(treeData, []);
      if (trail && trail.some((id) => !expanded.has(id))) {
        trail.forEach((id) => expanded.add(id));
        saveState();
        renderTree();
      }
      treeEl.querySelectorAll('.row[data-key]').forEach((row) => {
        const leaf = row.dataset.key.split('::');
        row.classList.toggle('selected',
          leaf[0] === current.projectId && leaf[2] === current.circuitName &&
          (!current.absolutePath || leaf[1] === current.absolutePath));
      });
    }

    treeFilter.addEventListener('input', renderTree);

    window.addEventListener('message', (event) => {
      if (event.data.type === 'flowData') {
        render(event.data);
      } else if (event.data.type === 'policyTree') {
        treeData = event.data.tree || [];
        treeMessage.dataset.error = event.data.error ? 'Could not load policies: ' + event.data.error : '';
        if (firstTree) {
          // First open: expand the top-level folders (e.g. "Policies").
          firstTree = false;
          treeData.forEach((node) => { if (node.kind !== 'policy') expanded.add(node.id); });
          if (treeData.length === 1 && treeData[0].kind === 'project') {
            treeData[0].children.forEach((node) => { if (node.kind !== 'policy') expanded.add(node.id); });
          }
          saveState();
        }
        renderTree();
        markSelected();
      }
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
}
