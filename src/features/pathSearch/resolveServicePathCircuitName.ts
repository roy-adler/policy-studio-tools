import { policyRefPath } from '../circuitSearch/textUtils';

/**
 * The policy a service path entry runs, as written (`/Policies/…/Name`).
 * Names can contain `/`, so it is kept whole; jump-to-circuit matches it
 * against the project's real policy names.
 */
export function resolveServicePathCircuitName(
  filterCircuit?: string,
): string | undefined {
  return policyRefPath(filterCircuit);
}
