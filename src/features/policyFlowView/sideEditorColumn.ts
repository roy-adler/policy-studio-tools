/** An editor group that already holds the policy file as a tab. */
export interface OpenFileGroup {
  /** The group's view column (1-based). */
  viewColumn: number;
  /** Whether the file's tab is the one currently shown in that group. */
  isActiveTab: boolean;
}

/**
 * Picks the editor group to show a filter's YAML in when it is clicked in the
 * Policy Flow view, so repeated clicks reuse one side editor instead of
 * opening the file again in a new group each time.
 *
 * Returns the column of a group that already has the file open (other than
 * the flow panel's own group, where it would cover the flow), preferring one
 * where the file is the visible tab. Returns undefined when there is none, and
 * the caller then opens the file beside the flow panel.
 */
export function pickFilterDefinitionColumn(
  panelColumn: number | undefined,
  groupsWithFile: readonly OpenFileGroup[],
): number | undefined {
  const candidates = groupsWithFile.filter((group) => group.viewColumn !== panelColumn);
  const visible = candidates.find((group) => group.isActiveTab);
  return (visible ?? candidates[0])?.viewColumn;
}
