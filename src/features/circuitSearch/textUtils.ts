export function offsetToPosition(content: string, offset: number): { line: number; character: number } {
  const before = content.slice(0, Math.max(0, offset));
  const lines = before.split('\n');
  return {
    line: lines.length - 1,
    character: lines[lines.length - 1]?.length ?? 0,
  };
}

export function offsetToRange(
  content: string,
  startOffset: number,
  endOffset: number,
): {
  start: { line: number; character: number };
  end: { line: number; character: number };
} {
  return {
    start: offsetToPosition(content, startOffset),
    end: offsetToPosition(content, endOffset),
  };
}

export function buildPreview(
  content: string,
  matchIndex: number,
  matchLength: number,
  maxLength: number,
): string {
  const half = Math.floor((maxLength - matchLength) / 2);
  const start = Math.max(0, matchIndex - half);
  const end = Math.min(content.length, matchIndex + matchLength + half);
  let excerpt = content.slice(start, end).replace(/\s+/g, ' ').trim();
  if (start > 0) {
    excerpt = `...${excerpt}`;
  }
  if (end < content.length) {
    excerpt = `${excerpt}...`;
  }
  return excerpt.slice(0, maxLength);
}

export function normalizeQuery(query: string): string {
  return query.trim();
}

/**
 * Removes YAML quoting from a raw scalar written as `'…'` or `"…"`. Only a
 * matching pair of quotes is removed, so an apostrophe that belongs to the
 * name (`Customers'`, `Don't stop`) is kept. Inside single quotes `''` stands
 * for one `'`; inside double quotes `\"` and `\\` are unescaped.
 */
export function unquoteYamlScalar(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\(["\\])/g, '$1');
  }
  return trimmed;
}

/**
 * Policy Studio flow links (start, success/failure, successNode/failureNode) often use
 * "./Filter Name", "../Filter Name", or a fully qualified project path such as
 * "Policies/Policy Library/Circuit/Filter".
 *
 * The value must already be unquoted (the YAML and XML parsers do that), so
 * quotes here are part of the filter name and are kept.
 */
export function normalizeFilterNodeRef(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  let trimmed = value.trim();
  if (!trimmed) {
    return trimmed;
  }
  trimmed = trimmed.replace(/^\.\//, '');
  if (trimmed.includes('/')) {
    const segment = trimmed.split('/').pop()?.trim();
    if (segment) {
      trimmed = segment;
    }
  }
  return trimmed;
}

/**
 * Name of the policy a delegation filter calls (`circuit:` / `circuitPK:`).
 * Exports store it as a path such as `/Policies/Commons/JWT verify`; the
 * policy is the last segment. A `/` inside a name is escaped as `\/`, so
 * only unescaped slashes separate segments. The value must already be
 * unquoted: quotes here belong to the name.
 */
export function policyRefName(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  const segments = trimmed.split(/(?<!\\)\//);
  const last = segments.pop()?.trim() || segments.filter((entry) => entry.trim()).pop()?.trim() || trimmed;
  return last.replace(/\\\//g, '/');
}

/** Field keys that hold the policy a delegation filter (CircuitDelegateFilter…) calls. */
export const POLICY_CALL_FIELDS = new Set(['circuit', 'circuitPK']);

export function matchesLiteral(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

export function exactMatch(haystack: string, needle: string): boolean {
  return haystack.toLowerCase() === needle.toLowerCase();
}

export function wordBoundaryMatch(haystack: string, needle: string): boolean {
  const pattern = new RegExp(`\\b${escapeRegex(needle)}\\b`, 'i');
  return pattern.test(haystack);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function findMatchIndex(haystack: string, needle: string): number {
  return haystack.toLowerCase().indexOf(needle.toLowerCase());
}
