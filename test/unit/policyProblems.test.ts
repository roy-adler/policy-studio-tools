import * as fs from 'fs/promises';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { buildCircuitIndex } from '../../src/features/circuitSearch/circuitIndex';
import { parsePolicyXml } from '../../src/features/circuitSearch/xmlPolicyParser';
import { parsePolicyYaml } from '../../src/features/circuitSearch/yamlPolicyParser';
import type { ParsedCircuit, ParsedFilter } from '../../src/features/circuitSearch/types';
import { buildFlowGraph } from '../../src/features/policyFlowView/flowGraph';
import { layoutFlowGraph } from '../../src/features/policyFlowView/flowLayout';
import {
  diagnoseCircuit,
  diagnosePolicyCalls,
  diagnoseProjects,
  policyKey,
  stronglyConnectedComponents,
} from '../../src/features/policyFlowView/policyProblems';
import {
  buildPolicyTree,
  type PolicyTreeFolder,
  type PolicyTreeLeaf,
  type PolicyTreeNode,
} from '../../src/features/policyFlowView/policyTree';
import type { PolicyStudioProject } from '../../src/features/projectRegistry/types';

const root = path.join(__dirname, '..', 'fixtures', 'policy-flow', 'faulty');

const project: PolicyStudioProject = {
  id: 'faulty',
  rootPath: root,
  workspaceFolder: root,
  relativePath: '',
  displayName: 'faulty',
  projectType: 'yaml',
};

async function load(relative: string) {
  const content = await fs.readFile(path.join(root, relative), 'utf8');
  const parsed = parsePolicyYaml(content);
  return { content, ...parsed, circuit: parsed.circuits[0] };
}

function filter(name: string, success?: string, failure?: string): ParsedFilter {
  return {
    name,
    startOffset: 0,
    endOffset: 0,
    attributes: [],
    referencedCircuits: [],
    content: '',
    successNode: success,
    failureNode: failure,
  };
}

function circuit(start: string | undefined, filters: ParsedFilter[]): ParsedCircuit {
  return { name: 'Test', startOffset: 0, endOffset: 0, startFilter: start, filters };
}

function kinds(problems: { kind: string; severity: string }[]) {
  return problems.map((problem) => `${problem.severity}:${problem.kind}`).sort();
}

function leaves(nodes: PolicyTreeNode[]): PolicyTreeLeaf[] {
  return nodes.flatMap((node) => (node.kind === 'policy' ? [node] : leaves(node.children)));
}

describe('stronglyConnectedComponents', () => {
  it('finds loops and handles a deep chain without recursion', () => {
    const edges: Record<string, string[]> = { a: ['b'], b: ['c'], c: ['a'], d: ['d'], e: [] };
    const components = stronglyConnectedComponents(Object.keys(edges), (n) => edges[n]);
    expect(components.map((c) => c.sort().join(''))).toEqual(expect.arrayContaining(['abc', 'd', 'e']));

    const chain = Array.from({ length: 20000 }, (_, i) => `n${i}`);
    const deep = stronglyConnectedComponents(chain, (n) => {
      const i = Number(n.slice(1));
      return i + 1 < chain.length ? [`n${i + 1}`] : [];
    });
    expect(deep).toHaveLength(chain.length);
  });
});

describe('diagnoseCircuit', () => {
  it('reports nothing for a healthy policy', async () => {
    const { circuit: healthy } = await load('Policies/Good/Healthy.yaml');
    expect(diagnoseCircuit(healthy)).toEqual([]);
  });

  it('reports a missing start filter', async () => {
    const { circuit: noStart } = await load('Policies/Broken/No Start.yaml');
    expect(kinds(diagnoseCircuit(noStart))).toEqual(['error:no-start']);
  });

  it('reports a start filter that does not exist', async () => {
    const { circuit: c } = await load('Policies/Broken/Start Missing.yaml');
    const problems = diagnoseCircuit(c);
    expect(kinds(problems)).toEqual(['error:start-missing']);
    expect(problems[0].message).toContain("'Removed Filter'");
  });

  it('reports dangling success/failure paths and unreachable filters', async () => {
    const { circuit: c } = await load('Policies/Broken/Dangling Paths.yaml');
    const problems = diagnoseCircuit(c);
    expect(kinds(problems)).toEqual(['error:dangling-link', 'warning:unreachable']);
    const dangling = problems.find((p) => p.kind === 'dangling-link');
    expect(dangling?.message).toBe(
      "'Validate' has a failure path to 'Ghost Handler', which does not exist.",
    );
    expect(dangling?.filters).toEqual(['Validate']);
    expect(problems.find((p) => p.kind === 'unreachable')?.filters).toEqual(['Leftover']);
  });

  it('reports duplicate filter names', async () => {
    const { circuit: c } = await load('Policies/Broken/Duplicate Names.yaml');
    expect(kinds(diagnoseCircuit(c))).toEqual(['error:duplicate-filter']);
  });

  it('reports a loop that has a way out as a warning', async () => {
    const { circuit: c } = await load('Policies/Loops/Retry Loop.yaml');
    const problems = diagnoseCircuit(c);
    expect(kinds(problems)).toEqual(['warning:filter-loop']);
    expect(problems[0].message).toBe("The flow loops: 'Call Backend' → 'Wait' → 'Call Backend'.");
    expect(problems[0].filters.sort()).toEqual(['Call Backend', 'Wait']);
  });

  it('reports a loop with no way out as an error', async () => {
    const { circuit: c } = await load('Policies/Loops/Endless Loop.yaml');
    expect(kinds(diagnoseCircuit(c))).toEqual(['error:endless-loop']);
  });

  it('reports a filter that links to itself', () => {
    const problems = diagnoseCircuit(circuit('A', [filter('A', 'A', 'B'), filter('B')]));
    expect(kinds(problems)).toEqual(['warning:filter-loop']);
    expect(problems[0].message).toBe("The flow loops: 'A' → 'A'.");
  });

  it('reports an empty policy as a warning', () => {
    expect(kinds(diagnoseCircuit(circuit(undefined, [])))).toEqual(['warning:empty-policy']);
  });
});

describe('diagnosePolicyCalls', () => {
  it('finds policies calling each other in a circle, through several policies', () => {
    const problems = diagnosePolicyCalls([
      { key: 'a', name: 'A', refs: ['B'] },
      { key: 'b', name: 'B', refs: ['c'] },
      { key: 'c', name: 'C', refs: ['A'] },
      { key: 'd', name: 'D', refs: ['A'] },
    ]);
    expect(problems.get('a')?.[0].message).toBe("Circular policy calls: 'A' → 'B' → 'C' → 'A'.");
    expect(problems.get('c')?.[0].message).toBe("Circular policy calls: 'C' → 'A' → 'B' → 'C'.");
    expect(problems.has('d')).toBe(false);
  });

  it('finds a policy that calls itself and calls to unknown policies', () => {
    const problems = diagnosePolicyCalls([
      { key: 's', name: 'Self', refs: ['Self', 'Nowhere'] },
    ]);
    expect(kinds(problems.get('s') ?? [])).toEqual([
      'error:policy-call-cycle',
      'warning:missing-policy-ref',
    ]);
    expect(problems.get('s')?.find((p) => p.kind === 'policy-call-cycle')?.message).toBe(
      "The policy calls itself: 'Self' → 'Self'.",
    );
  });
});

describe('policy calls in legacy XML', () => {
  it('does not treat success/failure links as calls to other policies', () => {
    const xml = `<Policies>
  <Circuit name="Legacy" start="Validate">
    <Filter name="Validate" type="Check" successNode="Respond" failureNode="Handle Error">
      <link successNode="Respond" failureNode="Handle Error"/>
    </Filter>
    <Filter name="Respond" type="Reflector"></Filter>
    <Filter name="Handle Error" type="AlertFilter"></Filter>
  </Circuit>
</Policies>`;
    const { circuits } = parsePolicyXml(xml);
    expect(circuits[0].filters[0].referencedCircuits).toContain('Respond');
    const index = {
      projectId: 'x',
      project,
      files: [{ absolutePath: '/x.xml', relativePath: 'x.xml', content: xml, circuits }],
      circuitByName: new Map(),
      invalidFiles: [],
      filesScanned: 1,
      builtAt: new Date(),
    };
    expect(diagnoseProjects([index]).get(policyKey('/x.xml', 'Legacy'))).toEqual([]);
  });
});

describe('faulty policies in the policy tree', () => {
  it('marks every faulty fixture policy and leaves the healthy one alone', async () => {
    const index = await buildCircuitIndex(project, { force: true });
    const tree = buildPolicyTree([index]);
    const byLabel = new Map(leaves(tree).map((leaf) => [leaf.label, leaf]));

    expect(byLabel.get('Healthy')?.problems).toBeUndefined();
    const errors = (label: string) => byLabel.get(label)?.problems?.errors ?? 0;
    const warnings = (label: string) => byLabel.get(label)?.problems?.warnings ?? 0;

    for (const label of [
      'Ping',
      'Pong',
      'Self Call',
      'Endless Loop',
      'Start Missing',
      'Dangling Paths',
      'Duplicate Names',
      'No Start',
      'Half Broken',
      'Not Valid',
    ]) {
      expect(errors(label), label).toBeGreaterThan(0);
    }
    expect(errors('Retry Loop')).toBe(0);
    expect(warnings('Retry Loop')).toBe(1);
    expect(errors('Calls Missing')).toBe(0);
    expect(warnings('Calls Missing')).toBe(1);

    expect(byLabel.get('Pong')?.problems?.messages).toEqual([
      "Circular policy calls: 'Pong' → 'Ping' → 'Pong'.",
    ]);
    expect(byLabel.get('Ping')?.problems?.messages).toEqual([
      "Circular policy calls: 'Ping' → 'Pong' → 'Ping'.",
    ]);
    expect(byLabel.get('Not Valid')?.problems?.messages[0]).toMatch(/^The file cannot be parsed: Malformed YAML/);
    expect(byLabel.get('Half Broken')?.problems?.messages[0]).toMatch(/^The policy file is not valid \(Malformed YAML/);

    const policies = tree[0] as PolicyTreeFolder;
    const folder = (label: string) =>
      policies.children.find((child) => child.label === label) as PolicyTreeFolder;
    expect(folder('Good').faulty).toBeUndefined();
    expect(folder('Loops').faulty).toEqual({ errors: 4, warnings: 1 });
    expect(folder('Broken').faulty).toEqual({ errors: 6, warnings: 1 });
    expect(policies.faulty).toEqual({ errors: 10, warnings: 2 });
  });

  it('ignores everything under META-INF', async () => {
    const index = await buildCircuitIndex(project, { force: true });
    expect(index.files.some((file) => file.relativePath.startsWith('META-INF/'))).toBe(true);

    const tree = buildPolicyTree([index]);
    expect(tree.map((node) => node.label)).not.toContain('META-INF');
    expect(leaves(tree).some((leaf) => leaf.filePath.startsWith('META-INF/'))).toBe(false);

    const problems = diagnoseProjects([index]);
    expect([...problems.keys()].some((key) => key.includes('META-INF'))).toBe(false);
  });

  it('does not list broken YAML files that are not policies', async () => {
    const index = await buildCircuitIndex(project, { force: true });
    index.files.push({
      absolutePath: path.join(root, 'Policies', 'Broken', '_parent.yaml'),
      relativePath: 'Policies/Broken/_parent.yaml',
      content: 'type: Folder\nfields: [',
      circuits: [],
      parseError: 'Malformed YAML',
    });
    const labels = leaves(buildPolicyTree([index])).map((leaf) => leaf.label);
    expect(labels).not.toContain('_parent');
  });

  it('checks the open policy’s calls against its current content', async () => {
    const index = await buildCircuitIndex(project, { force: true });
    const pingPath = path.join(root, 'Policies', 'Loops', 'Ping.yaml');
    const { circuit: ping } = await load('Policies/Loops/Ping.yaml');
    const fixed = { ...ping, filters: ping.filters.map((f) => ({ ...f, referencedCircuits: [], circuitRef: undefined })) };
    const problems = diagnoseProjects([index], { absolutePath: pingPath, circuit: fixed });
    expect(problems.get(policyKey(pingPath, 'Ping'))).toEqual([]);
  });
});

describe('faulty policies still render in the flow view', () => {
  it('shows a dangling path, an unreachable filter and their problems', async () => {
    const { content, circuit: c } = await load('Policies/Broken/Dangling Paths.yaml');
    const graph = buildFlowGraph(c, content);
    expect(graph.nodes.map((n) => n.id)).toContain('missing:Ghost Handler');
    const validate = graph.nodes.find((n) => n.id === 'Validate');
    expect(validate?.problemSeverity).toBe('error');
    expect(validate?.problems?.[0]).toContain('Ghost Handler');
    expect(graph.nodes.find((n) => n.id === 'Leftover')?.problemSeverity).toBe('warning');
    expect(graph.problems.map((p) => p.severity)).toEqual(['error', 'warning']);
  });

  it('gives duplicate filters their own nodes and edges', async () => {
    const { content, circuit: c } = await load('Policies/Broken/Duplicate Names.yaml');
    const graph = buildFlowGraph(c, content);
    expect(graph.nodes.map((n) => n.id)).toEqual(['Check', 'Check#2', 'Respond']);
    expect(graph.edges.map((e) => `${e.from}->${e.to}`)).toEqual(['Check->Respond', 'Check#2->Respond']);
    expect(graph.nodes.find((n) => n.id === 'Check#2')?.problemSeverity).toBe('error');
    expect(layoutFlowGraph(graph).positions.size).toBe(3);
  });

  it('marks loop edges and lays out an endless loop', async () => {
    const { content, circuit: c } = await load('Policies/Loops/Endless Loop.yaml');
    const graph = buildFlowGraph(c, content);
    expect(graph.edges).toHaveLength(4);
    expect(graph.edges.every((e) => e.inLoop)).toBe(true);
    expect(graph.nodes.every((n) => n.problemSeverity === 'error')).toBe(true);
    expect(layoutFlowGraph(graph).positions.size).toBe(2);
  });

  it('only marks the edges inside the loop', async () => {
    const { content, circuit: c } = await load('Policies/Loops/Retry Loop.yaml');
    const graph = buildFlowGraph(c, content);
    const loopEdges = graph.edges.filter((e) => e.inLoop).map((e) => `${e.from}->${e.to}`);
    expect(loopEdges.sort()).toEqual(['Call Backend->Wait', 'Wait->Call Backend']);
  });

  it('adds problems found across policies', async () => {
    const { content, circuit: c } = await load('Policies/Loops/Self Call.yaml');
    const index = await buildCircuitIndex(project, { force: true });
    const selfPath = path.join(root, 'Policies', 'Loops', 'Self Call.yaml');
    const extra = diagnoseProjects([index]).get(policyKey(selfPath, 'Self Call')) ?? [];
    const graph = buildFlowGraph(c, content, extra);
    expect(graph.problems.map((p) => p.message)).toEqual([
      "The policy calls itself: 'Self Call' → 'Self Call'.",
    ]);
    // The filter that makes the call is flagged in the flow.
    expect(graph.nodes.find((n) => n.id === 'Call Myself')?.problemSeverity).toBe('error');
  });

  it('still reads a policy whose YAML is broken, with the parse error', async () => {
    const { content, circuit: c, error } = await load('Policies/Broken/Half Broken.yaml');
    expect(error).toMatch(/^Malformed YAML/);
    expect(c.name).toBe('Half Broken');
    const graph = buildFlowGraph(c, content);
    expect(graph.nodes.map((n) => n.id)).toEqual(['Validate', 'Respond']);
  });
});
