import { describe, expect, it } from 'vitest';
import { pickFilterDefinitionColumn } from '../../src/features/policyFlowView/sideEditorColumn';

describe('pickFilterDefinitionColumn', () => {
  it('returns undefined when the file is not open yet, so it opens beside the flow', () => {
    expect(pickFilterDefinitionColumn(1, [])).toBeUndefined();
  });

  it('reuses the side group that already shows the file', () => {
    expect(pickFilterDefinitionColumn(1, [{ viewColumn: 2, isActiveTab: true }])).toBe(2);
  });

  it('ignores the flow panel’s own group so the flow is not covered', () => {
    expect(pickFilterDefinitionColumn(1, [{ viewColumn: 1, isActiveTab: false }])).toBeUndefined();
  });

  it('prefers a group where the file is the visible tab', () => {
    expect(
      pickFilterDefinitionColumn(1, [
        { viewColumn: 2, isActiveTab: false },
        { viewColumn: 3, isActiveTab: true },
      ]),
    ).toBe(3);
  });

  it('falls back to a group where the file is a background tab', () => {
    expect(pickFilterDefinitionColumn(1, [{ viewColumn: 3, isActiveTab: false }])).toBe(3);
  });
});
