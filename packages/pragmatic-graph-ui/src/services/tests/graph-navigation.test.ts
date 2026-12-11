import { describe, it } from 'node:test'
import * as assert from 'node:assert/strict'
import type { GraphData, GraphEdgeData, GraphNodeData, GraphTarget, IGraphSource } from '@pragmatic-tech-ai/pragmatic-graph-contracts'
import { GraphSession } from '../../graph-session.js'
import { GraphNavigation } from '../graph-navigation.js'
import { ExpandOutcomeKind } from '../expand-outcome.js'

// Answers LoadAdjacency from a fixed edge list, honoring the optional type filter like the real source.
class FakeSource implements IGraphSource
{
    public constructor(private readonly nodes: readonly GraphNodeData[], private readonly edges: readonly GraphEdgeData[])
    {
    }

    public LoadGraph(_target: GraphTarget): Promise<GraphData>
    {
        return Promise.resolve({ Nodes: [...this.nodes], Edges: [...this.edges] })
    }

    public LoadRoots(_target: GraphTarget): Promise<GraphData>
    {
        return Promise.resolve({ Nodes: [], Edges: [] })
    }

    public LoadEntity(_target: GraphTarget, _nodeId: string): Promise<GraphData>
    {
        return Promise.resolve({ Nodes: [], Edges: [] })
    }

    public LoadAdjacency(_target: GraphTarget, nodeId: string, relationshipType?: string): Promise<GraphData>
    {
        const edges = this.edges.filter(e => (e.From === nodeId || e.To === nodeId) && (relationshipType === undefined || e.Type === relationshipType))
        const ids = new Set(edges.map(e => (e.From === nodeId ? e.To : e.From)))
        return Promise.resolve({ Nodes: this.nodes.filter(n => ids.has(n.Id)), Edges: edges })
    }

    public RunQuery(_target: GraphTarget, _cypher: string): Promise<GraphData>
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

    public static Ids(session: GraphSession): string[]
    {
        return session.Nodes.map(n => n.Id).sort()
    }

    public static Navigation(nodes: GraphNodeData[], edges: GraphEdgeData[]): { session: GraphSession; nav: GraphNavigation }
    {
        const session = new GraphSession()
        session.Seed({ Nodes: [Fixtures.Node('s')], Edges: [] })
        return { session, nav: new GraphNavigation(session, new FakeSource([Fixtures.Node('s'), ...nodes], edges), Fixtures.Target) }
    }
}

describe('GraphNavigation', () =>
{
    it('expand_adds_neighbors_anchored_to_source', async () =>
    {
        const { session, nav } = Fixtures.Navigation([Fixtures.Node('a'), Fixtures.Node('b')], [{ From: 's', Type: 'r', To: 'a' }, { From: 'b', Type: 'r', To: 's' }])
        const outcome = await nav.Expand('s')
        assert.deepEqual(outcome, { Kind: ExpandOutcomeKind.Applied, Added: 2 })
        assert.deepEqual(Fixtures.Ids(session), ['a', 'b', 's'])
        assert.equal(session.Edges.length, 2)
        nav.Collapse('s')
        assert.deepEqual(Fixtures.Ids(session), ['s'])
        assert.equal(session.Edges.length, 0)
    })

    it('collapse_removes_only_unanchored', async () =>
    {
        const { session, nav } = Fixtures.Navigation([Fixtures.Node('a'), Fixtures.Node('b')], [{ From: 's', Type: 'r', To: 'a' }, { From: 's', Type: 'r', To: 'b' }])
        await nav.Expand('s')
        session.Pin('a')
        nav.Collapse('s')
        assert.deepEqual(Fixtures.Ids(session), ['a', 's'])
    })

    it('expand_over_cap_requires_type', async () =>
    {
        const nodes: GraphNodeData[] = []
        const edges: GraphEdgeData[] = []
        for (let i = 0; i < 51; i++)
        {
            nodes.push(Fixtures.Node(`n${i}`))
            edges.push({ From: 's', Type: i % 2 === 0 ? 'x' : 'y', To: `n${i}` })
        }
        const { session, nav } = Fixtures.Navigation(nodes, edges)
        const outcome = await nav.Expand('s')
        assert.deepEqual(outcome, { Kind: ExpandOutcomeKind.OverCap, Total: 51 })
        assert.deepEqual(Fixtures.Ids(session), ['s'])
        assert.equal(session.Edges.length, 0)
        const types = await nav.RelationshipTypesOf('s')
        assert.deepEqual([...types], [['x', 26], ['y', 25]])
    })

    it('expand_at_cap_applies', async () =>
    {
        const nodes: GraphNodeData[] = []
        const edges: GraphEdgeData[] = []
        for (let i = 0; i < 50; i++)
        {
            nodes.push(Fixtures.Node(`n${i}`))
            edges.push({ From: 's', Type: 'x', To: `n${i}` })
        }
        const { session, nav } = Fixtures.Navigation(nodes, edges)
        const outcome = await nav.Expand('s')
        assert.deepEqual(outcome, { Kind: ExpandOutcomeKind.Applied, Added: 50 })
        assert.equal(session.Nodes.length, 51)
    })

    it('expand_without_neighbors_is_empty', async () =>
    {
        const { session, nav } = Fixtures.Navigation([], [])
        const outcome = await nav.Expand('s')
        assert.deepEqual(outcome, { Kind: ExpandOutcomeKind.Empty })
        assert.deepEqual(Fixtures.Ids(session), ['s'])
    })

    it('expand_by_type_pulls_only_that_type', async () =>
    {
        const { session, nav } = Fixtures.Navigation([Fixtures.Node('a'), Fixtures.Node('b')], [{ From: 's', Type: 'x', To: 'a' }, { From: 's', Type: 'y', To: 'b' }])
        await nav.ExpandByType('s', 'x')
        assert.deepEqual(Fixtures.Ids(session), ['a', 's'])
        assert.deepEqual(session.Edges, [{ From: 's', Type: 'x', To: 'a' }])
    })
})
