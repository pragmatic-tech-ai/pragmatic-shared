import { describe, it } from 'node:test'
import * as assert from 'node:assert/strict'
import type { GraphData, GraphNodeData, GraphTarget, IGraphSource } from '@pragmatic-tech-ai/pragmatic-graph-contracts'
import { GraphSession } from '../../graph-session.js'
import { GraphQueryRunner } from '../graph-query-runner.js'

// Answers RunQuery with scripted data, or rejects with a scripted error; records the Cypher it received.
class FakeSource implements IGraphSource
{
    public readonly Cyphers: string[] = []

    public constructor(private readonly outcome: GraphData | Error | string)
    {
    }

    public RunQuery(_target: GraphTarget, cypher: string): Promise<GraphData>
    {
        this.Cyphers.push(cypher)
        return this.outcome instanceof Error || typeof this.outcome === 'string' ? Promise.reject(this.outcome) : Promise.resolve(this.outcome)
    }

    public LoadGraph(_target: GraphTarget): Promise<GraphData>
    {
        return Promise.resolve({ Nodes: [], Edges: [] })
    }

    public LoadRoots(_target: GraphTarget): Promise<GraphData>
    {
        return Promise.resolve({ Nodes: [], Edges: [] })
    }

    public LoadEntity(_target: GraphTarget, _nodeId: string): Promise<GraphData>
    {
        return Promise.resolve({ Nodes: [], Edges: [] })
    }

    public LoadAdjacency(_target: GraphTarget, _nodeId: string, _relationshipType?: string): Promise<GraphData>
    {
        return Promise.resolve({ Nodes: [], Edges: [] })
    }
}

class Fixtures
{
    public static readonly Target: GraphTarget = { Name: 'env', Source: 'test' }

    public static Node(id: string): GraphNodeData
    {
        return { Id: id, Concept: null, Label: id, Properties: {} }
    }

    public static Setup(outcome: GraphData | Error | string): { session: GraphSession; runner: GraphQueryRunner; source: FakeSource }
    {
        const source = new FakeSource(outcome)
        const session = new GraphSession()
        session.Seed({ Nodes: [Fixtures.Node('seed')], Edges: [] })
        return { session, source, runner: new GraphQueryRunner(session, source, Fixtures.Target) }
    }

    public static Ids(session: GraphSession): string[]
    {
        return session.Nodes.map(n => n.Id).sort()
    }
}

describe('GraphQueryRunner', () =>
{
    it('run_merges_node_results', async () =>
    {
        const { session, runner, source } = Fixtures.Setup({ Nodes: [Fixtures.Node('a'), Fixtures.Node('b')], Edges: [] })
        const result = await runner.Run('MATCH (n) RETURN n')
        assert.deepEqual(result, { Ok: true, Added: 2 })
        assert.deepEqual(Fixtures.Ids(session), ['a', 'b', 'seed'])
        assert.equal(source.Cyphers[0], 'MATCH (n) RETURN n')
    })

    it('non_node_result_reports_error', async () =>
    {
        const { session, runner } = Fixtures.Setup({ Nodes: [], Edges: [] })
        const result = await runner.Run('MATCH (n) RETURN count(n)')
        assert.deepEqual(result, { Ok: false, Message: 'Query must return nodes.' })
        assert.deepEqual(Fixtures.Ids(session), ['seed'])
    })

    it('query_error_surfaces_message', async () =>
    {
        const { session, runner } = Fixtures.Setup(new Error('syntax error at 3'))
        const result = await runner.Run('BAD')
        assert.deepEqual(result, { Ok: false, Message: 'syntax error at 3' })
        assert.deepEqual(Fixtures.Ids(session), ['seed'])
    })

    it('non_error_throw_reports_fallback_message', async () =>
    {
        const { session, runner } = Fixtures.Setup('boom')
        const result = await runner.Run('BAD')
        assert.deepEqual(result, { Ok: false, Message: 'Query failed.' })
        assert.deepEqual(Fixtures.Ids(session), ['seed'])
    })
})
