import * as fs from 'fs/promises';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { buildCircuitIndex } from '../../src/features/circuitSearch/circuitIndex';
import { policyRefName } from '../../src/features/circuitSearch/textUtils';
import { parsePolicyXml } from '../../src/features/circuitSearch/xmlPolicyParser';
import { parsePolicyYaml } from '../../src/features/circuitSearch/yamlPolicyParser';
import { buildFlowGraph } from '../../src/features/policyFlowView/flowGraph';
import { getFlowPanelHtml } from '../../src/features/policyFlowView/flowPanelHtml';
import { diagnoseProjects, policyKey } from '../../src/features/policyFlowView/policyProblems';
import type { PolicyStudioProject } from '../../src/features/projectRegistry/types';

// A CircuitDelegateFilter calls another policy through its `circuitPK` field.
// The flow view shows "↗ Open <policy>" on such a filter (and opens the called
// policy's flow in its own tab on double-click), so the parsers must read it.

const projectRoot = path.join(
  __dirname,
  '..',
  'fixtures',
  'policy-flow',
  'studio-export',
  'AUTH_GATEWAY',
  'AUTH_GATEWAY_YAML',
);

describe('policyRefName', () => {
  it('takes the last path segment of a policy path', () => {
    expect(policyRefName('/Policies/Commons/JWT verify')).toBe('JWT verify');
    expect(policyRefName("/Policies/Commons/Owner's check'")).toBe("Owner's check'");
    expect(policyRefName('JWT verify')).toBe('JWT verify');
  });

  it('keeps an escaped slash inside a policy name', () => {
    expect(policyRefName('/Policies/Commons/Read\\/Write check')).toBe('Read/Write check');
  });

  it('ignores empty values', () => {
    expect(policyRefName('  ')).toBeUndefined();
    expect(policyRefName(undefined)).toBeUndefined();
  });
});

describe('CircuitDelegateFilter circuitPK', () => {
  it('is read from a Policy Studio YAML export', async () => {
    const content = await fs.readFile(path.join(projectRoot, 'Policies/Auth/Check Token.yaml'), 'utf8');
    expect(content).toContain('circuitPK: /Policies/Commons/JWT verify');
    const { circuits } = parsePolicyYaml(content);
    const delegate = circuits[0].filters.find((filter) => filter.type === 'CircuitDelegateFilter');
    expect(delegate?.circuitRef).toBe('JWT verify');
    expect(delegate?.referencedCircuits).toEqual(['JWT verify']);

    const node = buildFlowGraph(circuits[0], content).nodes.find((entry) => entry.name === delegate?.name);
    expect(node?.circuitRef).toBe('JWT verify');
  });

  it('is read by the fallback parser when the YAML is not valid', () => {
    const content = [
      'type: FilterCircuit',
      'fields:',
      '  name: Outer',
      '  start: ./Inception',
      'children:',
      '- type: CircuitDelegateFilter',
      '  fields:',
      '    name: Inception',
      '    circuitPK: "/Policies/Dreams/Inner Dream"',
      '  routing:',
      '    success: ../Done',
      '- type: TrueFilter',
      '  fields:',
      '    name: Done',
      '  bad: [unclosed',
    ].join('\n');
    const { circuits, error } = parsePolicyYaml(content);
    expect(error).toBeTruthy();
    const delegate = circuits[0]?.filters.find((filter) => filter.name === 'Inception');
    expect(delegate?.circuitRef).toBe('Inner Dream');
  });

  it('is read from an XML entity reference (innermost FilterCircuit key)', () => {
    const content = `<?xml version="1.0" encoding="UTF-8"?>
<entityStoreData>
  <entity type="FilterCircuit">
    <fval name="name"><value>Outer</value></fval>
    <entity type="CircuitDelegateFilter">
      <fval name="name"><value>Inception</value></fval>
      <fval name="circuitPK"><value contentType="reference"><key type="CircuitContainer"><id field="name" value="Policies"/><key type="FilterCircuit"><id field="name" value="Inner &amp; Dream / Read"/></key></key></value></fval>
    </entity>
  </entity>
</entityStoreData>`;
    const { circuits } = parsePolicyXml(content);
    const delegate = circuits[0].filters.find((filter) => filter.type === 'CircuitDelegateFilter');
    expect(delegate?.name).toBe('Inception');
    expect(delegate?.circuitRef).toBe('Inner & Dream / Read');
    expect(delegate?.referencedCircuits).toContain('Inner & Dream / Read');
  });

  it('counts as a policy call that resolves inside the project', async () => {
    const project: PolicyStudioProject = {
      id: 'auth-gateway',
      rootPath: projectRoot,
      workspaceFolder: projectRoot,
      relativePath: '',
      displayName: 'auth-gateway',
      projectType: 'yaml',
    };
    const index = await buildCircuitIndex(project, { force: true });
    expect(index.circuitByName.get('JWT verify')).toHaveLength(1);
    const problems = diagnoseProjects([index]).get(
      policyKey(path.join(projectRoot, 'Policies', 'Auth', 'Check Token.yaml'), 'Check Token'),
    );
    expect(problems?.some((problem) => problem.kind === 'missing-policy-ref')).toBeFalsy();
  });
});

describe('flow panel', () => {
  it('opens a delegation filter\'s policy on double-click, with a valid script', () => {
    const html = getFlowPanelHtml('testnonce');
    const script = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
    expect(() => new Function('acquireVsCodeApi', script)).not.toThrow();
    expect(script).toContain("addEventListener('dblclick'");
    expect(script).toContain("type: 'openCircuit', circuitName: node.circuitRef");
  });
});
