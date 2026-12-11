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
    private static readonly MatchById = 'MATCH (s) WHERE s.id = $nodeId RETURN s AS n';
    private static readonly MatchAdjacency = `MATCH (s)-[r]-(n) WHERE s.id = $nodeId RETURN DISTINCT n UNION ${GraphCypherSource.MatchById}`;
    private static readonly MatchAdjacencyByType = `MATCH (s)-[r]-(n) WHERE s.id = $nodeId AND type(r) = $relationshipType RETURN DISTINCT n UNION ${GraphCypherSource.MatchById}`;
    private static readonly NodeIdParam = 'nodeId';
    private static readonly RelationshipTypeParam = 'relationshipType';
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

    // Neighbors of `nodeId` and the edges joining them to it. The query also returns the node itself
    // (its cell carries its outgoing refs); the node is dropped from the result and only edges that
    // touch it (and match the type, when given) are kept.
    public async LoadAdjacency(target: GraphTarget, nodeId: string, relationshipType?: string): Promise<GraphData>
    {
        const filtered = relationshipType !== undefined;
        const cypher = filtered ? GraphCypherSource.MatchAdjacencyByType : GraphCypherSource.MatchAdjacency;
        const params: { [k: string]: string } = { [GraphCypherSource.NodeIdParam]: nodeId };
        if (filtered)
        {
            params[GraphCypherSource.RelationshipTypeParam] = relationshipType;
        }
        const data = await this.LoadByCypher(target, cypher, params);
        return {
            Nodes: data.Nodes.filter(node => node.Id !== nodeId),
            Edges: data.Edges.filter(edge => (edge.From === nodeId || edge.To === nodeId) && (!filtered || edge.Type === relationshipType)),
        };
    }

    // The full node by id (all fields, plus its outgoing edges from the cell's refs). The board tile
    // may carry a lossy cell; this is the by-id fetch the detail form builds its entity from.
    public LoadEntity(target: GraphTarget, nodeId: string): Promise<GraphData>
    {
        return this.LoadByCypher(target, GraphCypherSource.MatchById, { [GraphCypherSource.NodeIdParam]: nodeId });
    }

    // The caller's Cypher is forwarded unchanged; the result decodes through the same node-cell path.
    // NOT guarded here: the protocol's cypher query command (CypherQueryParams) carries no read-only
    // or mutation flag, and a syntactic filter would be brittle. Read-only access is enforced by the
    // injected ICypherTransport / the backend's read endpoint (cypher/query, never cypher/execute).
    // Gating writes belongs to the editing project (Project #3).
    public RunQuery(target: GraphTarget, cypher: string): Promise<GraphData>
    {
        return this.LoadByCypher(target, cypher);
    }

    private async LoadByCypher(target: GraphTarget, cypher: string, params?: { readonly [k: string]: string }): Promise<GraphData>
    {
        const nodes: GraphNodeData[] = [];
        const edges: GraphEdgeData[] = [];
        let cursor: string | undefined;
        do
        {
            const page = await this.transport.Cypher(target, cypher, params, cursor === undefined ? undefined : { cursor });
            for (const row of page.items)
            {
                // Reuse the protocol's canonical node-cell decoder (the `$node` wrapper
                // discrimination) rather than a private copy, so the two cannot drift.
                const cell = CypherCells.AsNode(row[GraphCypherSource.NodeColumn]);
                if (cell === undefined)
                {
                    continue;
                }
                nodes.push({ Id: cell.id, Concept: cell.concept, Label: cell.label, Properties: GraphCypherSource.Unwrap(cell.fields) });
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

    // Each wire field is a { value, definitionOrigin, valueOrigin } wrapper; the graph data carries the
    // bare scalar. A null value means "no value" and is omitted.
    private static Unwrap(fields: { readonly [name: string]: { readonly value: string | number | boolean | null } }): Record<string, string | number | boolean>
    {
        const out: Record<string, string | number | boolean> = {};
        for (const [name, snapshot] of Object.entries(fields))
        {
            if (snapshot.value !== null)
            {
                out[name] = snapshot.value;
            }
        }
        return out;
    }
}
