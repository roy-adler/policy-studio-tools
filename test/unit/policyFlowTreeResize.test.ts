import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TREE_WIDTH,
  MIN_TREE_WIDTH,
  getFlowPanelHtml,
  normalizeTreeWidth,
} from '../../src/features/policyFlowView/flowPanelHtml';

describe('policy tree pane resizing', () => {
  it('renders a keyboard-focusable drag handle next to the tree pane', () => {
    const html = getFlowPanelHtml('testnonce');
    expect(html).toMatch(/<\/aside>\s*<div id="tree-splitter" role="separator"/);
    expect(html).toContain('tabindex="0"');
    expect(html).toContain("type: 'treeWidth'");
    expect(html).toContain('col-resize');
  });

  it('starts at the default width when no width was remembered', () => {
    const html = getFlowPanelHtml('testnonce');
    expect(html).toContain(`width: ${DEFAULT_TREE_WIDTH}px;`);
    expect(html).toContain(`aria-valuenow="${DEFAULT_TREE_WIDTH}"`);
    expect(html).not.toContain('max-width: 45vw');
  });

  it('starts at the width remembered from another panel', () => {
    const html = getFlowPanelHtml('testnonce', { treeWidth: 412.4 });
    expect(html).toContain('width: 412px;');
    expect(html).toContain('aria-valuenow="412"');
  });

  it('normalizes stored widths', () => {
    expect(normalizeTreeWidth(undefined)).toBe(DEFAULT_TREE_WIDTH);
    expect(normalizeTreeWidth('300')).toBe(DEFAULT_TREE_WIDTH);
    expect(normalizeTreeWidth(Number.NaN)).toBe(DEFAULT_TREE_WIDTH);
    expect(normalizeTreeWidth(20)).toBe(MIN_TREE_WIDTH);
    expect(normalizeTreeWidth(333.6)).toBe(334);
  });
});
