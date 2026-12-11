import type { GraphData } from './graph-data.js';
import type { GraphTarget } from './graph-target.js';

// A source of graph data for a target, independent of HOW it is read. A live-Cypher source is
// one implementation; a frozen bundle or snapshot cache can be another without touching callers.
export interface IGraphSource
{
    LoadGraph(target: GraphTarget): Promise<GraphData>;
    // The roots: nodes with no incoming edge, plus their outgoing edges. Seeds an incremental session.
    LoadRoots(target: GraphTarget): Promise<GraphData>;
    // The neighbors of `nodeId` (either direction) plus the edges connecting them to it, optionally
    // restricted to one relationship type. The node itself is not included in the result.
    LoadAdjacency(target: GraphTarget, nodeId: string, relationshipType?: string): Promise<GraphData>;
    // The full node `nodeId` (all its fields) plus its outgoing edges (from the node's refs), fetched by id. A board cell may
    // be lossy; this is what a detail form builds its entity from.
    LoadEntity(target: GraphTarget, nodeId: string): Promise<GraphData>;
    // Runs a caller-supplied Cypher query verbatim and decodes the node results into GraphData.
    RunQuery(target: GraphTarget, cypher: string): Promise<GraphData>;
}
