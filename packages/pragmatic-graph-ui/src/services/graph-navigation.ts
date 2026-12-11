import type { GraphTarget, IGraphSource } from '@pragmatic-tech-ai/pragmatic-graph-contracts'
import type { GraphSession } from '../graph-session.js'

// GraphNavigation - expands and collapses nodes of a GraphSession through the source's adjacency.
// An expansion whose neighbor count exceeds ExpandCap is not applied: the caller offers
// RelationshipTypesOf and calls ExpandByType instead.
export class GraphNavigation
{
    private static readonly ExpandCap = 50

    public constructor(
        private readonly session: GraphSession,
        private readonly source: IGraphSource,
        private readonly target: GraphTarget)
    {
    }

    // Adds the node's neighbors anchored to it; over the cap the working set is left unchanged.
    public async Expand(nodeId: string): Promise<void>
    {
        const data = await this.source.LoadAdjacency(this.target, nodeId)
        if (data.Nodes.length > GraphNavigation.ExpandCap)
        {
            return
        }
        this.session.AddExpansion(nodeId, data)
    }

    public Collapse(nodeId: string): void
    {
        this.session.Collapse(nodeId)
    }

    public async ExpandByType(nodeId: string, relationshipType: string): Promise<void>
    {
        const data = await this.source.LoadAdjacency(this.target, nodeId, relationshipType)
        this.session.AddExpansion(nodeId, data)
    }

    // The relationship types joining the node to its neighbors, with edge counts.
    public async RelationshipTypesOf(nodeId: string): Promise<ReadonlyMap<string, number>>
    {
        const data = await this.source.LoadAdjacency(this.target, nodeId)
        const counts = new Map<string, number>()
        for (const edge of data.Edges)
        {
            counts.set(edge.Type, (counts.get(edge.Type) ?? 0) + 1)
        }
        return counts
    }
}
