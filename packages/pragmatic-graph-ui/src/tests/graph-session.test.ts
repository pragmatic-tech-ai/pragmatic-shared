import { describe, it } from 'node:test'
import * as assert from 'node:assert/strict'
import type { GraphData, GraphEdgeData, GraphNodeData } from '@pragmatic-tech-ai/pragmatic-graph-contracts'
import { GraphSession } from '../graph-session.js'

class Fakes
{
    private static readonly EdgeType = 'LINKS'

    public static Node(id: string): GraphNodeData
    {
        return { Id: id, Concept: null, Label: id, Properties: {} }
    }

    public static Edge(from: string, to: string): GraphEdgeData
    {
        return { From: from, Type: Fakes.EdgeType, To: to }
    }

    public static Data(ids: string[], edges: Array<[string, string]> = []): GraphData
    {
        return { Nodes: ids.map(i => Fakes.Node(i)), Edges: edges.map(e => Fakes.Edge(e[0], e[1])) }
    }

    public static Ids(session: GraphSession): string[]
    {
        return session.Nodes.map(n => n.Id).sort()
    }
}

describe('GraphSession', () =>
{
    it('seed_adds_roots_and_edges', () =>
    {
        const s = new GraphSession()
        s.Seed(Fakes.Data(['a', 'b'], [['a', 'b']]))
        assert.deepEqual(Fakes.Ids(s), ['a', 'b'])
        assert.equal(s.Edges.length, 1)
        assert.equal(s.SelectedId, undefined)
    })

    it('expansion_anchors_to_source', () =>
    {
        const s = new GraphSession()
        s.Seed(Fakes.Data(['a']))
        s.AddExpansion('a', Fakes.Data(['b', 'c'], [['a', 'b'], ['a', 'c']]))
        assert.deepEqual(Fakes.Ids(s), ['a', 'b', 'c'])
        s.Collapse('a')
        assert.deepEqual(Fakes.Ids(s), ['a'])
        assert.equal(s.Edges.length, 0)
    })

    it('shared_node_survives_until_last_anchor', () =>
    {
        const s = new GraphSession()
        s.Seed(Fakes.Data(['p', 'q']))
        s.AddExpansion('p', Fakes.Data(['x'], [['p', 'x']]))
        s.AddExpansion('q', Fakes.Data(['x'], [['q', 'x']]))
        s.Collapse('p')
        assert.deepEqual(Fakes.Ids(s), ['p', 'q', 'x'])
        assert.equal(s.Edges.length, 2)
        s.Collapse('q')
        assert.deepEqual(Fakes.Ids(s), ['p', 'q'])
        assert.equal(s.Edges.length, 0)
    })

    it('cycle_collapse_terminates', () =>
    {
        const s = new GraphSession()
        s.Seed(Fakes.Data(['a']))
        s.AddExpansion('a', Fakes.Data(['b'], [['a', 'b']]))
        s.AddExpansion('b', Fakes.Data(['a'], [['b', 'a']]))
        s.Collapse('a')
        assert.deepEqual(Fakes.Ids(s), ['a'])
        assert.equal(s.Edges.length, 0)
        s.Collapse('b')
        assert.deepEqual(Fakes.Ids(s), ['a'])
    })

    it('non_seeded_cycle_retained_by_stale_cross_anchors', () =>
    {
        const s = new GraphSession()
        s.Seed(Fakes.Data(['s']))
        s.AddExpansion('s', Fakes.Data(['a'], [['s', 'a']]))
        s.AddExpansion('a', Fakes.Data(['b'], [['a', 'b']]))
        s.AddExpansion('b', Fakes.Data(['a'], [['b', 'a']]))
        s.Collapse('s')
        // Deliberate no-cascade behavior: the cycle's cross-anchors keep a,b alive (flagged for whole-branch review).
        assert.deepEqual(Fakes.Ids(s), ['a', 'b', 's'])
        assert.equal(s.Edges.length, 3)
    })

    it('select_of_absent_id_is_ignored', () =>
    {
        const s = new GraphSession()
        s.Seed(Fakes.Data(['a']))
        s.Select('a')
        s.Select('ghost')
        assert.equal(s.SelectedId, 'a')
        assert.deepEqual(Fakes.Ids(s), ['a'])
    })

    it('collapse_of_unknown_source_does_not_raise_changed', () =>
    {
        const s = new GraphSession()
        s.Seed(Fakes.Data(['a']))
        let count = 0
        s.Changed.subscribe(() => { count++ })
        s.Collapse('nobody')
        assert.equal(count, 0)
    })

    it('seed_root_never_collapsed', () =>
    {
        const s = new GraphSession()
        s.Seed(Fakes.Data(['a', 'b']))
        s.AddExpansion('a', Fakes.Data(['b'], [['a', 'b']]))
        s.Collapse('a')
        assert.deepEqual(Fakes.Ids(s), ['a', 'b'])
        s.Collapse('b')
        assert.deepEqual(Fakes.Ids(s), ['a', 'b'])
    })

    it('selected_and_pinned_survive_collapse', () =>
    {
        const s = new GraphSession()
        s.Seed(Fakes.Data(['a']))
        s.AddExpansion('a', Fakes.Data(['b', 'c', 'd'], [['a', 'b'], ['a', 'c'], ['a', 'd']]))
        s.Select('b')
        s.Pin('c')
        assert.equal(s.SelectedId, 'b')
        s.Collapse('a')
        assert.deepEqual(Fakes.Ids(s), ['a', 'b', 'c'])
        assert.equal(s.Edges.length, 2)
    })

    it('merge_pins_results', () =>
    {
        const s = new GraphSession()
        s.Seed(Fakes.Data(['a']))
        s.AddExpansion('a', Fakes.Data(['b'], [['a', 'b']]))
        s.Merge(Fakes.Data(['b', 'm'], [['b', 'm']]))
        s.Collapse('a')
        assert.deepEqual(Fakes.Ids(s), ['a', 'b', 'm'])
        assert.equal(s.Edges.length, 2)
    })

    it('edges_pruned_with_endpoints', () =>
    {
        const s = new GraphSession()
        s.Seed(Fakes.Data(['a']))
        s.AddExpansion('a', Fakes.Data(['b', 'c'], [['a', 'b'], ['b', 'c']]))
        assert.equal(s.Edges.length, 2)
        s.Collapse('a')
        assert.equal(s.Edges.length, 0)
        assert.deepEqual(Fakes.Ids(s), ['a'])
    })

    it('changed_raised_on_each_mutation', () =>
    {
        const s = new GraphSession()
        let count = 0
        s.Changed.subscribe(() => { count++ })
        s.Seed(Fakes.Data(['a']))
        assert.equal(count, 1)
        s.AddExpansion('a', Fakes.Data(['b']))
        assert.equal(count, 2)
        s.Merge(Fakes.Data(['m']))
        assert.equal(count, 3)
        s.Select('b')
        assert.equal(count, 4)
        s.Pin('m')
        assert.equal(count, 5)
        s.Collapse('a')
        assert.equal(count, 6)
    })
})
