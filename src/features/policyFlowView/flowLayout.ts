import type { FlowEdge, FlowLayout, FlowNodePosition, PolicyFlowGraph } from './types';

export const NODE_WIDTH = 180;
export const NODE_HEIGHT = 56;
const HORIZONTAL_GAP = 48;
const VERTICAL_GAP = 72;
const MARGIN = 32;

/**
 * Simple top-down layered layout: the start filter sits on layer 0 and each
 * node is placed one layer below its earliest predecessor (BFS depth). Nodes
 * not connected to the start (unreachable filters, or every node when there is
 * no start) are appended on layers below the connected flow.
 */
export function layoutFlowGraph(graph: PolicyFlowGraph): FlowLayout {
  const layerByNode = new Map<string, number>();

  const startId = graph.nodes.find((node) => node.isStart)?.id;
  if (startId) {
    layerByNode.set(startId, 0);
    const queue = [startId];
    while (queue.length > 0) {
      const current = queue.shift() as string;
      const currentLayer = layerByNode.get(current) ?? 0;
      for (const edge of graph.edges) {
        if (edge.from === current && !layerByNode.has(edge.to)) {
          layerByNode.set(edge.to, currentLayer + 1);
          queue.push(edge.to);
        }
      }
    }
  }

  let overflowLayer = layerByNode.size > 0 ? Math.max(...layerByNode.values()) + 1 : 0;
  for (const node of graph.nodes) {
    if (!layerByNode.has(node.id)) {
      layerByNode.set(node.id, overflowLayer);
      overflowLayer += 1;
    }
  }

  const nodesPerLayer = new Map<number, string[]>();
  for (const node of graph.nodes) {
    const layer = layerByNode.get(node.id) ?? 0;
    const bucket = nodesPerLayer.get(layer) ?? [];
    bucket.push(node.id);
    nodesPerLayer.set(layer, bucket);
  }

  const positions = new Map<string, FlowNodePosition>();
  let maxRowWidth = 0;
  for (const [layer, ids] of nodesPerLayer) {
    const rowWidth = ids.length * NODE_WIDTH + (ids.length - 1) * HORIZONTAL_GAP;
    maxRowWidth = Math.max(maxRowWidth, rowWidth);
    ids.forEach((id, index) => {
      positions.set(id, {
        layer,
        index,
        x: MARGIN + index * (NODE_WIDTH + HORIZONTAL_GAP),
        y: MARGIN + layer * (NODE_HEIGHT + VERTICAL_GAP),
      });
    });
  }

  const layerCount = nodesPerLayer.size > 0 ? Math.max(...nodesPerLayer.keys()) + 1 : 0;
  return {
    positions,
    width: maxRowWidth + MARGIN * 2,
    height: layerCount * (NODE_HEIGHT + VERTICAL_GAP) - (layerCount > 0 ? VERTICAL_GAP : 0) + MARGIN * 2,
  };
}

/** Gap between the widest row and the first lane used by edges that run back up. */
export const BACK_EDGE_LANE_OFFSET = 28;
/** Distance between two neighbouring back-edge lanes. */
export const BACK_EDGE_LANE_SPACING = 12;

interface Point {
  x: number;
  y: number;
}

/**
 * Adds an SVG `path` to every edge whose ends are placed. Edges that run back
 * up share no lane: each gets its own vertical lane right of the graph, and
 * `extraWidth` is the room those lanes need beyond the layout's width.
 */
export function routeFlowEdges(
  edges: FlowEdge[],
  positions: Record<string, Point>,
): { edges: FlowEdge[]; extraWidth: number } {
  const rightmost = Math.max(0, ...Object.values(positions).map((p) => p.x + NODE_WIDTH));
  let lanes = 0;
  const routed = edges.map((edge) => {
    const from = positions[edge.from];
    const to = positions[edge.to];
    if (!from || !to) {
      return edge;
    }
    const hasSibling = edges.some(
      (other) => other !== edge && other.from === edge.from && other.to === edge.to,
    );
    let laneX = 0;
    if (to.y < from.y || edge.from === edge.to) {
      // A failure edge parallel to a success edge reuses its lane (shifted).
      const sharesLane = hasSibling && edge.kind === 'failure';
      if (!sharesLane || lanes === 0) {
        lanes += 1;
      }
      laneX = rightmost + BACK_EDGE_LANE_OFFSET + (lanes - 1) * BACK_EDGE_LANE_SPACING;
    }
    return { ...edge, path: routeFlowEdge(from, to, edge.kind, hasSibling, laneX) };
  });
  const extraWidth = lanes > 0 ? BACK_EDGE_LANE_OFFSET + lanes * BACK_EDGE_LANE_SPACING : 0;
  return { edges: routed, extraWidth };
}

/**
 * SVG path for one edge, in canvas coordinates.
 *
 * Forward edges (target on a lower layer) run from the bottom of the source to
 * the top of the target. Edges to a filter on the same or a higher layer must
 * not do that: a curve from the source's bottom up to the target's top passes
 * *behind* the target box, its arrowhead lands hidden on the top border, and
 * the visible part looks like an outgoing path of the target.
 *
 * - Same layer: out of the source's bottom, through the gap below the row,
 *   up into the target's bottom (arrow points up).
 * - Higher layer (or a filter linking to itself): out of the source's bottom,
 *   right to a vertical lane beside the whole graph (`laneX`), up to the gap
 *   above the target, and down into the target's top (arrow points down).
 *   Both ends are shifted off-centre so they don't sit on forward edges.
 */
export function routeFlowEdge(
  from: Point,
  to: Point,
  kind: 'success' | 'failure',
  hasParallelSibling: boolean,
  laneX: number,
): string {
  if (to.y > from.y) {
    const dx = hasParallelSibling ? (kind === 'success' ? -10 : 10) : 0;
    const x1 = from.x + NODE_WIDTH / 2 + dx;
    const y1 = from.y + NODE_HEIGHT;
    const x2 = to.x + NODE_WIDTH / 2 + dx;
    const y2 = to.y;
    const midY = (y1 + y2) / 2;
    return `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
  }

  const shift = hasParallelSibling && kind === 'failure' ? 12 : 0;
  const x1 = from.x + NODE_WIDTH / 2 + 28 + shift;
  const y1 = from.y + NODE_HEIGHT;
  const below = y1 + VERTICAL_GAP * 0.3 + shift / 2;

  if (to.y === from.y && to.x !== from.x) {
    const x2 = to.x + NODE_WIDTH / 2 - 28 + shift;
    return roundedPath([
      { x: x1, y: y1 },
      { x: x1, y: below },
      { x: x2, y: below },
      { x: x2, y: to.y + NODE_HEIGHT },
    ]);
  }

  const x2 = to.x + NODE_WIDTH / 2 + 28 + shift;
  const above = to.y - VERTICAL_GAP * 0.3 - shift / 2;
  const lane = laneX + shift;
  return roundedPath([
    { x: x1, y: y1 },
    { x: x1, y: below },
    { x: lane, y: below },
    { x: lane, y: above },
    { x: x2, y: above },
    { x: x2, y: to.y },
  ]);
}

/** Polyline through `points` with rounded corners. */
function roundedPath(points: Point[], radius = 10): string {
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1];
    const corner = points[i];
    const next = points[i + 1];
    const inLength = Math.hypot(corner.x - prev.x, corner.y - prev.y);
    const outLength = Math.hypot(next.x - corner.x, next.y - corner.y);
    const r = Math.min(radius, inLength / 2, outLength / 2);
    if (r <= 0) {
      continue;
    }
    const enter = {
      x: corner.x - ((corner.x - prev.x) / inLength) * r,
      y: corner.y - ((corner.y - prev.y) / inLength) * r,
    };
    const exit = {
      x: corner.x + ((next.x - corner.x) / outLength) * r,
      y: corner.y + ((next.y - corner.y) / outLength) * r,
    };
    d += ` L ${round(enter.x)} ${round(enter.y)} Q ${corner.x} ${corner.y}, ${round(exit.x)} ${round(exit.y)}`;
  }
  const last = points[points.length - 1];
  return `${d} L ${last.x} ${last.y}`;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
