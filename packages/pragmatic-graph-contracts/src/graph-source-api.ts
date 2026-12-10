import type { GraphData } from './graph-data.js';
import type { GraphTarget } from './graph-target.js';

// A source of graph data for a target, independent of HOW it is read. A live-Cypher source is
// one implementation; a frozen bundle or snapshot cache can be another without touching callers.
export interface IGraphSource
{
    LoadGraph(target: GraphTarget): Promise<GraphData>;
}
