import type { TextRange } from '../circuitSearch/types';
import type { PolicyProblem, PolicyProblemSeverity } from './policyProblems';

export type FlowEdgeKind = 'success' | 'failure';

export interface FlowNode {
  /** Unique node id. Real filters use the filter name; missing targets use `missing:<name>`. */
  id: string;
  name: string;
  filterType?: string;
  isStart: boolean;
  /** No outgoing success edge — the flow ends here. */
  isTerminal: boolean;
  /** Reachable from the start filter (always true when the circuit has no start). */
  reachable: boolean;
  /** Synthetic node for a link target that has no filter definition. */
  missing: boolean;
  /** Policy this filter calls (delegation filters), as written, e.g. `/Policies/Folder/Name`. */
  circuitRef?: string;
  /** Name of the called policy, for display: resolved against the project when possible. */
  circuitLabel?: string;
  range?: TextRange;
  /** Worst severity among the problems that involve this filter. */
  problemSeverity?: PolicyProblemSeverity;
  /** Messages of the problems that involve this filter. */
  problems?: string[];
}

export interface FlowEdge {
  from: string;
  to: string;
  kind: FlowEdgeKind;
  /** Link points at a filter that does not exist in the circuit. */
  dangling: boolean;
  /** SVG path in canvas coordinates, set once the graph is laid out. */
  path?: string;
  /** Both ends are part of the same loop in the flow. */
  inLoop?: boolean;
}

export interface PolicyFlowGraph {
  circuitName: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  warnings: string[];
  /** Everything wrong with this policy, errors first. */
  problems: PolicyProblem[];
}

export interface FlowNodePosition {
  layer: number;
  /** Index within the layer, left to right. */
  index: number;
  x: number;
  y: number;
  /** Box width, sized to the filter's name. */
  width: number;
}

export interface FlowLayout {
  positions: Map<string, FlowNodePosition>;
  width: number;
  height: number;
}
