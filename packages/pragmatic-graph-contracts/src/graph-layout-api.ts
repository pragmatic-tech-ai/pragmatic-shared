import type { GraphEdgeData, GraphNodeData } from './graph-data.js';

export type NodeGeometry = { Left: number; Top: number; Width: number; Height: number };

// Computes node geometry for a graph. `existing` carries geometry to keep stable (for example
// positions the user already settled) while new nodes are placed around it.
export interface IGraphLayout
{
    Compute(nodes: readonly GraphNodeData[], edges: readonly GraphEdgeData[], existing?: ReadonlyMap<string, NodeGeometry>): Map<string, NodeGeometry>;
}
