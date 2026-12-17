import type { FlowNode } from './types';

/** Narrowest a filter box gets; short names keep the familiar size. */
export const MIN_NODE_WIDTH = 180;
/**
 * Widest a filter box gets. Names longer than this (about 70 characters) are
 * squeezed to fit by the webview instead of being cut off.
 */
export const MAX_NODE_WIDTH = 520;
/** Left and right padding inside a box (text starts at x = 10). */
const PADDING = 12;
/** Room the START badge needs at the right of the name line. */
const START_BADGE_ROOM = 46;
/** Room the error/warning mark needs at the right of the name line. */
const PROBLEM_MARK_ROOM = 22;

const NARROW = new Set(Array.from("iljIt.,:;'|!()[]{} f-/r`"));
const WIDE = new Set(Array.from('mwMW@%'));

/**
 * Estimated width in px of `text` at `fontSize`, for the VS Code UI font
 * (Segoe UI, SF, Ubuntu…). The extension host has no DOM to measure text, so
 * this errs on the wide side: a box a few px too wide is fine, a cut-off name
 * is not.
 */
export function estimateTextWidth(text: string, fontSize: number): number {
  let em = 0;
  for (const ch of text) {
    if (NARROW.has(ch)) {
      em += 0.32;
    } else if (WIDE.has(ch)) {
      em += 0.9;
    } else if (ch >= 'A' && ch <= 'Z') {
      em += 0.68;
    } else if (ch.charCodeAt(0) > 0x2e7f) {
      // CJK and other full-width characters.
      em += 1;
    } else {
      em += 0.58;
    }
  }
  return Math.ceil(em * fontSize * 1.05);
}

/** Width of the box for one filter, so its name, type and link line fit. */
export function flowNodeWidth(node: FlowNode): number {
  let nameRoom = 0;
  if (node.isStart) {
    nameRoom += START_BADGE_ROOM;
  } else if (node.problemSeverity) {
    nameRoom += PROBLEM_MARK_ROOM;
  }
  const typeLine = node.missing
    ? 'Missing filter'
    : (node.filterType || 'Filter') + (!node.reachable ? ' · unreachable' : '');
  const lines = [
    estimateTextWidth(node.name, 12) + nameRoom,
    estimateTextWidth(typeLine, 10) + (node.isStart && node.problemSeverity ? PROBLEM_MARK_ROOM : 0),
    node.circuitRef ? estimateTextWidth('↗ Open ' + (node.circuitLabel ?? node.circuitRef), 10) : 0,
  ];
  const needed = Math.max(...lines) + PADDING * 2;
  return Math.min(MAX_NODE_WIDTH, Math.max(MIN_NODE_WIDTH, needed));
}
