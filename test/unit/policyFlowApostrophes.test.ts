import * as fs from 'fs/promises';
import path from 'path';
import { describe, expect, it } from 'vitest';
import type { ParsedCircuit } from '../../src/features/circuitSearch/types';
import { normalizeFilterNodeRef, policyRefLabel, policyRefPath, unquoteYamlScalar } from '../../src/features/circuitSearch/textUtils';
import { parsePolicyXml } from '../../src/features/circuitSearch/xmlPolicyParser';
import { parsePolicyYaml } from '../../src/features/circuitSearch/yamlPolicyParser';
import { diagnoseCircuit } from '../../src/features/policyFlowView/policyProblems';

const root = path.join(__dirname, '..', 'fixtures', 'policy-flow', 'apostrophes');

const read = (name: string) => fs.readFile(path.join(root, name), 'utf8');

function expectResolved(circuit: ParsedCircuit | undefined) {
  expect(circuit?.name).toBe("Customer's Policy");
  expect(circuit?.startFilter).toBe("Check 'admin' role");
  const byName = new Map(circuit?.filters.map((filter) => [filter.name, filter]));
  expect([...byName.keys()].sort()).toEqual(
    ["Check 'admin' role", "Done'", "Load user's data", "Reject: user's role"].sort(),
  );
  expect(byName.get("Check 'admin' role")?.successNode).toBe("Load user's data");
  expect(byName.get("Check 'admin' role")?.failureNode).toBe("Reject: user's role");
  expect(byName.get("Load user's data")?.successNode).toBe("Done'");
  expect(diagnoseCircuit(circuit!)).toEqual([]);
}

describe('filter names with apostrophes', () => {
  it('YAML: start, success and failure links resolve and no false errors are reported', async () => {
    const { circuits, error } = parsePolicyYaml(await read("Customer's Policy.yaml"));
    expect(error).toBeUndefined();
    expectResolved(circuits[0]);
    expect(circuits[0]?.filters.find((f) => f.name === "Load user's data")?.circuitRef).toBe("/Policies/Commons/Owner's lookup");
  });

  it('YAML with a syntax error: the fallback line parser keeps apostrophes too', async () => {
    const broken = `${await read("Customer's Policy.yaml")}  description: [unclosed\n`;
    const { circuits, error } = parsePolicyYaml(broken);
    expect(error).toBeDefined();
    expectResolved(circuits[0]);
  });

  it('XML: raw and escaped (&apos;, &#39;) apostrophes resolve and no false errors are reported', async () => {
    const { circuits, error } = parsePolicyXml(await read("Customer's Policy.xml"));
    expect(error).toBeUndefined();
    expectResolved(circuits.find((circuit) => circuit.name === "Customer's Policy"));
  });

  it('simplified XML: attribute values with apostrophes resolve', () => {
    const { circuits } = parsePolicyXml(
      `<Circuit name="P" start="Don't stop"><Filter name="Don't stop" successNode="B&apos;s"></Filter><Filter name="B's"></Filter></Circuit>`,
    );
    expect(circuits[0]?.startFilter).toBe("Don't stop");
    expect(circuits[0]?.filters[0]?.successNode).toBe("B's");
    expect(diagnoseCircuit(circuits[0]!)).toEqual([]);
  });

  it('reference helpers keep quotes that belong to the name', () => {
    expect(normalizeFilterNodeRef("../Customers'")).toBe("Customers'");
    expect(normalizeFilterNodeRef("'Admin'")).toBe("'Admin'");
    expect(policyRefPath("/Policies/Owner's lookup'")).toBe("/Policies/Owner's lookup'");
    expect(policyRefLabel("/Policies/Owner's lookup'")).toBe("Owner's lookup'");
    expect(unquoteYamlScalar("'../Reject: user''s role'")).toBe("../Reject: user's role");
    expect(unquoteYamlScalar('"../Load user\'s data"')).toBe("../Load user's data");
    expect(unquoteYamlScalar("../Done'")).toBe("../Done'");
  });
});
