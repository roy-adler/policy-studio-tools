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
 * Filter names can contain `/` themselves, so only the leading `./` / `../`
 * is removed here and the rest is kept whole. Which filter a qualified path
 * (or a name with slashes) points at is decided against the circuit's real
 * filter names by `resolveFilterLinks`.
 *
 * The value must already be unquoted (the YAML and XML parsers do that), so
 * quotes here are part of the filter name and are kept.
 */
export function normalizeFilterNodeRef(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return trimmed;
  }
  return trimmed.replace(/^(?:\.\.?\/)+/, '');
}

/**
 * Which of `names` a path-like reference points at. Names may contain `/`,
 * so the reference is not split: an exact match wins, otherwise the longest
 * name the reference ends with, right after a `/` (the rest is the folder
 * path). Returns every name tied for the best match; empty when none fits.
 */
export function resolveNameRef(
  ref: string,
  names: Iterable<string>,
  options: { ignoreCase?: boolean } = {},
): string[] {
  const fold = (value: string) => (options.ignoreCase ? value.toLowerCase() : value);
  const target = fold(ref.trim());
  if (!target) {
    return [];
  }
  const withoutRoot = target.replace(/^\/+/, '');
  const exact: string[] = [];
  let best: string[] = [];
  let bestLength = 0;
  for (const name of names) {
    const candidate = fold(name.trim());
    if (!candidate) {
      continue;
    }
    if (candidate === target || candidate === withoutRoot) {
      exact.push(name);
      continue;
    }
    if (target.endsWith(`/${candidate}`)) {
      if (candidate.length > bestLength) {
        best = [name];
        bestLength = candidate.length;
      } else if (candidate.length === bestLength) {
        best.push(name);
      }
    }
  }
  return exact.length > 0 ? exact : best;
}

/** Points a circuit's start and success/failure links at its real filter names. */
export function resolveFilterLinks<
  C extends { startFilter?: string; filters: { name: string; successNode?: string; failureNode?: string }[] },
>(circuit: C): C {
  const names = [...new Set(circuit.filters.map((filter) => filter.name))];
  const own = new Set(names);
  const resolve = (link: string | undefined): string | undefined => {
    if (!link || own.has(link) || !link.includes('/')) {
      return link;
    }
    const matches = resolveNameRef(link, names);
    return matches.length === 1 ? matches[0] : link;
  };
  circuit.startFilter = resolve(circuit.startFilter);
  for (const filter of circuit.filters) {
    filter.successNode = resolve(filter.successNode);
    filter.failureNode = resolve(filter.failureNode);
  }
  return circuit;
}

/**
 * The policy a delegation filter calls (`circuit:` / `circuitPK:`), as
 * written: a path such as `/Policies/Commons/JWT verify`. Policy and folder
 * names can contain `/`, so the path is kept whole and matched against the
 * project's policies with `resolvePolicyRef`. The value must already be
 * unquoted: quotes here belong to the name.
 */
export function policyRefPath(value: string | undefined): string | undefined {
  const trimmed = value?.trim().replace(/^\.\//, '');
  return trimmed ? trimmed : undefined;
}

/** Names of the project's policies a policy reference points at (case-insensitive). */
export function resolvePolicyRef(ref: string, policyNames: Iterable<string>): string[] {
  return resolveNameRef(ref, policyNames, { ignoreCase: true });
}

/**
 * Short label for a policy reference that could not be resolved: the part
 * after the policy folder. Only a guess, since names can contain `/`.
 */
export function policyRefLabel(ref: string): string {
  const trimmed = ref.trim().replace(/^\/+/, '');
  const parts = trimmed.split('/');
  // Exports put policies under `Policies/<folders…>/<name>`; with no folders
  // known, the last non-empty segment is the best guess.
  const last = [...parts].reverse().find((part) => part.trim());
  return last?.trim() ?? trimmed;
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
