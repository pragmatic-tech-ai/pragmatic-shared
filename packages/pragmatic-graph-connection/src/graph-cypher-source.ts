import type { GraphData, GraphEdgeData, GraphNodeData, GraphTarget, IGraphSource } from '@pragmatic-tech-ai/pragmatic-graph-contracts';
import { CypherCells } from '@pragmatic-tech-ai/pragmatic-protocol/browser';
import type { ICypherTransport } from './cypher-transport.js';

// Reads the live graph behind a target environment via Cypher and shapes it into a
// source-agnostic GraphData. `MATCH (n) RETURN n` with NO modelId returns the WHOLE graph; each
// row is a single node cell (`{ $node: CypherNodeCellDto }`) whose `refs` carry its outgoing edges,
// so one query yields nodes AND edges. Paged: follow `nextCursor` until exhausted.
export class GraphCypherSource implements IGraphSource
{
    private static readonly MatchAllNodes = 'MATCH (n) RETURN n';
    private static readonly MatchRootNodes = 'MATCH (n) WHERE NOT ()-->(n) RETURN n';
    private static readonly NodeColumn = 0;

    public constructor(private readonly transport: ICypherTransport)
    {
    }

    public LoadGraph(target: GraphTarget): Promise<GraphData>
    {
        return this.LoadByCypher(target, GraphCypherSource.MatchAllNodes);
    }

    // Roots only: nodes with no incoming edge (the heuristic seed), with their outgoing edges.
    public LoadRoots(target: GraphTarget): Promise<GraphData>
    {
        return this.LoadByCypher(target, GraphCypherSource.MatchRootNodes);
    }

    private async LoadByCypher(target: GraphTarget, cypher: string): Promise<GraphData>
    {
        const nodes: GraphNodeData[] = [];
        const edges: GraphEdgeData[] = [];
        let cursor: string | undefined;
        do
        {
            const page = await this.transport.Cypher(target, cypher, undefined, cursor === undefined ? undefined : { cursor });
            for (const row of page.items)
            {
                // Reuse the protocol's canonical node-cell decoder (the `$node` wrapper
                // discrimination) rather than a private copy, so the two cannot drift.
                const cell = CypherCells.AsNode(row[GraphCypherSource.NodeColumn]);
                if (cell === undefined)
                {
                    continue;
                }
                nodes.push({ Id: cell.id, Concept: cell.concept, Label: cell.label, Properties: { ...cell.fields } });
                for (const [type, targets] of Object.entries(cell.refs))
                {
                    for (const to of targets)
                    {
                        edges.push({ From: cell.id, Type: type, To: to });
                    }
                }
            }
            cursor = page.nextCursor;
        }
        while (cursor !== undefined);
        return { Nodes: nodes, Edges: edges };
    }
}
