import type { ParsedCircuit } from '../circuitSearch/types';
import { offsetToRange, policyRefLabel } from '../circuitSearch/textUtils';
import { diagnoseCircuit, stronglyConnectedComponents, type PolicyProblem } from './policyProblems';
import type { FlowEdge, FlowNode, PolicyFlowGraph } from './types';

function missingNodeId(name: string): string {
  return `missing:${name}`;
}

/**
 * Builds the renderable flow graph for one circuit: filter nodes, green/red
 * edges, start/terminal markers, reachability, dangling links, loops, and the
 * policy's problems (plus `extraProblems` found across policies, such as
 * circular policy calls). A faulty policy always still produces a graph.
 */
export function buildFlowGraph(
  circuit: ParsedCircuit,
  fileContent: string,
  extraProblems: PolicyProblem[] = [],
): PolicyFlowGraph {
  const warnings: string[] = [];
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const nodeById = new Map<string, FlowNode>();

  const seenNames = new Map<string, number>();
  const filterNodeIds: string[] = [];
  for (const filter of circuit.filters) {
    // Duplicate filter names still get their own node; links resolve to the first.
    const occurrence = (seenNames.get(filter.name) ?? 0) + 1;
    seenNames.set(filter.name, occurrence);
    const node: FlowNode = {
      id: occurrence === 1 ? filter.name : `${filter.name}#${occurrence}`,
      name: filter.name,
      filterType: filter.type,
      isStart: false,
      isTerminal: true,
      reachable: true,
      missing: false,
      circuitRef: filter.circuitRef,
      circuitLabel: filter.circuitRef ? policyRefLabel(filter.circuitRef) : undefined,
      range: fileContent
        ? offsetToRange(fileContent, filter.startOffset, filter.endOffset)
        : undefined,
    };
    nodes.push(node);
    nodeById.set(node.id, node);
    filterNodeIds.push(node.id);
  }

  const ensureTarget = (name: string): { id: string; dangling: boolean } => {
    if (nodeById.has(name)) {
      return { id: name, dangling: false };
    }
    const id = missingNodeId(name);
    if (!nodeById.has(id)) {
      const missing: FlowNode = {
        id,
        name,
        isStart: false,
        isTerminal: true,
        reachable: true,
        missing: true,
      };
      nodes.push(missing);
      nodeById.set(id, missing);
    }
    return { id, dangling: true };
  };

  circuit.filters.forEach((filter, filterIndex) => {
    const from = filterNodeIds[filterIndex];
    if (filter.successNode) {
      const target = ensureTarget(filter.successNode);
      edges.push({ from, to: target.id, kind: 'success', dangling: target.dangling });
      const source = nodeById.get(from);
      if (source) {
        source.isTerminal = false;
      }
    }
    if (filter.failureNode) {
      const target = ensureTarget(filter.failureNode);
      edges.push({ from, to: target.id, kind: 'failure', dangling: target.dangling });
    }
  });

  const startNode = circuit.startFilter ? nodeById.get(circuit.startFilter) : undefined;

  if (circuit.startFilter && !startNode) {
    warnings.push(
      `Start filter '${circuit.startFilter}' is not defined in circuit '${circuit.name}'.`,
    );
  } else if (!circuit.startFilter) {
    warnings.push(`Circuit '${circuit.name}' has no resolvable start filter.`);
  }

  if (startNode) {
    startNode.isStart = true;

    const reachable = new Set<string>([startNode.id]);
    const queue = [startNode.id];
    while (queue.length > 0) {
      const current = queue.shift() as string;
      for (const edge of edges) {
        if (edge.from === current && !reachable.has(edge.to)) {
          reachable.add(edge.to);
          queue.push(edge.to);
        }
      }
    }

    for (const node of nodes) {
      node.reachable = node.missing || reachable.has(node.id);
    }
  }

  markLoops(nodes, edges);

  const problems = [...diagnoseCircuit(circuit), ...extraProblems].sort((a, b) =>
    a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1,
  );
  for (const problem of problems) {
    for (const name of problem.filters) {
      for (const node of nodes) {
        if (node.missing || node.name !== name) {
          continue;
        }
        node.problems = [...(node.problems ?? []), problem.message];
        if (node.problemSeverity !== 'error') {
          node.problemSeverity = problem.severity;
        }
      }
    }
  }

  return {
    circuitName: circuit.name,
    nodes,
    edges,
    warnings,
    problems,
  };
}

function markLoops(nodes: FlowNode[], edges: FlowEdge[]): void {
  const successors = new Map<string, string[]>();
  for (const edge of edges) {
    const list = successors.get(edge.from) ?? [];
    list.push(edge.to);
    successors.set(edge.from, list);
  }
  const componentOf = new Map<string, number>();
  stronglyConnectedComponents(
    nodes.map((node) => node.id),
    (id) => successors.get(id) ?? [],
  ).forEach((component, index) => {
    for (const id of component) {
      componentOf.set(id, index);
    }
  });
  for (const edge of edges) {
    edge.inLoop = edge.from === edge.to || componentOf.get(edge.from) === componentOf.get(edge.to);
  }
}
