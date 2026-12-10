import { layered, layoutKey as keyOf, type LayeredCell, type LayeredGraph, type Layout } from "../layered/layout";
import type { EdgeKind, Graph, GraphEdge, GraphNode, NodeKind } from "./graph";

export const NODE_HEIGHT: Record<NodeKind, number> = { role: 48, aria: 50, queue: 48, group: 52 };

const KIND_RANK: Record<EdgeKind, number> = { under: 0, formunder: 1, target: 2, study: 3, lease: 4, flow: 5 };

function asLayered(graph: Graph): LayeredGraph<GraphNode, GraphEdge> {
  const cells: LayeredCell[] = graph.cells.map((c) => ({ id: c.id, parent: c.parent, top: c.roles, main: [c.group, c.aria, ...c.queues].filter((id): id is string => id !== undefined), anchor: c.aria }));
  return { nodes: graph.nodes, edges: graph.edges, cells };
}

export const layoutKey = (graph: Graph): string => keyOf(asLayered(graph));

export const layoutOf = (graph: Graph): Layout<GraphEdge> => layered(asLayered(graph), { height: (n) => NODE_HEIGHT[n.kind], rank: (e) => KIND_RANK[e.kind] });
