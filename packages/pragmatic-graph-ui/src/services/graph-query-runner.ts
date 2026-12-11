import type { GraphData, GraphTarget, IGraphSource } from '@pragmatic-tech-ai/pragmatic-graph-contracts'
import type { GraphSession } from '../graph-session.js'

export type GraphQueryResult = { Ok: true; Added: number } | { Ok: false; Message: string }

// GraphQueryRunner - runs a manual Cypher query and merges its node results into the working set.
// A result that projects to no nodes, or a failing query, leaves the working set unchanged.
export class GraphQueryRunner
{
    private static readonly MustReturnNodes = 'Query must return nodes.'
    private static readonly UnknownError = 'Query failed.'

    public constructor(
        private readonly session: GraphSession,
        private readonly source: IGraphSource,
        private readonly target: GraphTarget)
    {
    }

    public async Run(cypher: string): Promise<GraphQueryResult>
    {
        let data: GraphData
        try
        {
            data = await this.source.RunQuery(this.target, cypher)
        }
        catch (error)
        {
            return { Ok: false, Message: error instanceof Error ? error.message : GraphQueryRunner.UnknownError }
        }
        if (data.Nodes.length === 0)
        {
            return { Ok: false, Message: GraphQueryRunner.MustReturnNodes }
        }
        this.session.Merge(data)
        return { Ok: true, Added: data.Nodes.length }
    }
}
