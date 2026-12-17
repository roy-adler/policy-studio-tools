import * as fs from 'fs/promises';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { buildCircuitIndex } from '../../src/features/circuitSearch/circuitIndex';
import { buildCircuitReferenceGraph } from '../../src/features/circuitGraph/buildCircuitReferenceGraph';
import { resolveCircuitDefinitions } from '../../src/features/circuitNavigation/circuitNavigation';
import {
  policyRefLabel,
  policyRefPath,
  resolveFilterLinks,
  resolvePolicyRef,
} from '../../src/features/circuitSearch/textUtils';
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

describe('policy references', () => {
  const names = ['JWT verify', 'CustomersAPI - /customersAPI/v1/', 'v1/', 'Read/Write check'];

  it('matches a policy path against the real names, even when names contain /', () => {
    expect(resolvePolicyRef('/Policies/Commons/JWT verify', names)).toEqual(['JWT verify']);
    expect(resolvePolicyRef('/Policies/A/B/CustomersAPI - /customersAPI/v1/', names)).toEqual([
      'CustomersAPI - /customersAPI/v1/',
    ]);
    expect(resolvePolicyRef('/Policies/Commons/Read/Write check', names)).toEqual(['Read/Write check']);
    expect(resolvePolicyRef('/policies/commons/jwt VERIFY', names)).toEqual(['JWT verify']);
    expect(resolvePolicyRef('JWT verify', names)).toEqual(['JWT verify']);
    expect(resolvePolicyRef('/Policies/Commons/Nope', names)).toEqual([]);
  });

  it('keeps the written path and guesses a label only for display', () => {
    expect(policyRefPath('  /Policies/Commons/JWT verify ')).toBe('/Policies/Commons/JWT verify');
    expect(policyRefPath('  ')).toBeUndefined();
    expect(policyRefLabel('/Policies/Commons/JWT verify')).toBe('JWT verify');
  });

  it('resolves filter links whose names contain /', () => {
    const circuit = {
      startFilter: 'Check /customers path',
      filters: [
        { name: 'Check /customers path', successNode: 'Policies/X/Route/Reject: not /customers' },
        { name: 'Reject: not /customers' },
      ],
    };
    resolveFilterLinks(circuit);
    expect(circuit.startFilter).toBe('Check /customers path');
    expect(circuit.filters[0].successNode).toBe('Reject: not /customers');
  });
});

describe('names with slashes (fixture slash-names)', () => {
  const slashRoot = path.join(__dirname, '..', 'fixtures', 'policy-flow', 'slash-names');
  const slashProject: PolicyStudioProject = {
    id: 'slash-names',
    rootPath: slashRoot,
    workspaceFolder: slashRoot,
    relativePath: '',
    displayName: 'slash-names',
    projectType: 'yaml',
  };

  it('keeps filter names and links with / whole, so the flow has no dangling paths', async () => {
    const content = await fs.readFile(path.join(slashRoot, 'Policies/Entry/Route requests.yaml'), 'utf8');
    const { circuits, error } = parsePolicyYaml(content);
    expect(error).toBeUndefined();
    const circuit = circuits[0];
    expect(circuit.startFilter).toBe('Call customers / v1');
    const call = circuit.filters.find((filter) => filter.name === 'Call customers / v1');
    expect(call?.failureNode).toBe('Reject: not /customers');
    expect(call?.circuitRef).toBe('/Policies/Validation/CustomersAPI - /customersAPI/v1/');

    const graph = buildFlowGraph(circuit, content);
    expect(graph.nodes.some((node) => node.missing)).toBe(false);
    expect(graph.problems.filter((problem) => problem.severity === 'error')).toEqual([]);
  });

  it('resolves circuitPK to the policy whose name contains /, with no false "not in this project" warning', async () => {
    const index = await buildCircuitIndex(slashProject, { force: true });
    expect([...index.circuitByName.keys()]).toContain('CustomersAPI - /customersAPI/v1/');
    const problems = diagnoseProjects([index]).get(
      policyKey(path.join(slashRoot, 'Policies', 'Entry', 'Route requests.yaml'), 'Route requests'),
    );
    expect(problems ?? []).toEqual([]);
  });

  it('opens the right policy (not the shorter v1/ one) and the switch case targets too', async () => {
    const deps = {
      getProjects: () => [slashProject],
      getIndex: (project: PolicyStudioProject) => buildCircuitIndex(project),
    } as unknown as Parameters<typeof resolveCircuitDefinitions>[0];
    const customers = await resolveCircuitDefinitions(
      deps,
      slashProject.id,
      '/Policies/Validation/CustomersAPI - /customersAPI/v1/',
    );
    expect(customers.map((entry) => entry.circuitName)).toEqual(['CustomersAPI - /customersAPI/v1/']);

    const registrations = await resolveCircuitDefinitions(
      deps,
      slashProject.id,
      '/Policies/Validation/RegistrationAPI - /api/registrations/v1',
    );
    expect(registrations.map((entry) => entry.circuitName)).toEqual(['RegistrationAPI - /api/registrations/v1']);

    const index = await buildCircuitIndex(slashProject);
    const graph = buildCircuitReferenceGraph(index);
    expect(graph.edges.some((edge) => edge.isMissing)).toBe(false);
  });
});

describe('CircuitDelegateFilter circuitPK', () => {
  it('is read from a Policy Studio YAML export', async () => {
    const content = await fs.readFile(path.join(projectRoot, 'Policies/Auth/Check Token.yaml'), 'utf8');
    expect(content).toContain('circuitPK: /Policies/Commons/JWT verify');
    const { circuits } = parsePolicyYaml(content);
    const delegate = circuits[0].filters.find((filter) => filter.type === 'CircuitDelegateFilter');
    expect(delegate?.circuitRef).toBe('/Policies/Commons/JWT verify');
    expect(delegate?.referencedCircuits).toEqual(['/Policies/Commons/JWT verify']);

    const node = buildFlowGraph(circuits[0], content).nodes.find((entry) => entry.name === delegate?.name);
    expect(node?.circuitRef).toBe('/Policies/Commons/JWT verify');
    expect(node?.circuitLabel).toBe('JWT verify');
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
    expect(delegate?.circuitRef).toBe('/Policies/Dreams/Inner Dream');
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
