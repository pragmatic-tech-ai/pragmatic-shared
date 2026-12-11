import { describe, it } from 'node:test'
import * as assert from 'node:assert/strict'
import type { GraphNodeData } from '@pragmatic-tech-ai/pragmatic-graph-contracts'
import { GraphSession } from '../../graph-session.js'
import { GraphDetailPresenter } from '../graph-detail-presenter.js'
import type { NodeDetailSurface } from '../node-detail-surface.js'

class FakeSurface
{
    public readonly Shown: GraphNodeData[] = []

    public ShowFor(node: GraphNodeData): Promise<void>
    {
        this.Shown.push(node)
        return Promise.resolve()
    }
}

class Fixtures
{
    public static readonly A: GraphNodeData = { Id: 'a', Concept: 'x', Label: 'A', Properties: {} }
    public static readonly B: GraphNodeData = { Id: 'b', Concept: 'x', Label: 'B', Properties: {} }

    public static Make(): { session: GraphSession; surface: FakeSurface; presenter: GraphDetailPresenter }
    {
        const session = new GraphSession()
        session.Seed({ Nodes: [Fixtures.A, Fixtures.B], Edges: [] })
        const surface = new FakeSurface()
        return { session, surface, presenter: new GraphDetailPresenter(session, surface as unknown as NodeDetailSurface) }
    }
}

describe('GraphDetailPresenter', () =>
{
    it('selecting_a_node_drives_show_for', () =>
    {
        const { session, surface, presenter } = Fixtures.Make()
        presenter.Bind()
        session.Select('a')
        session.Select('b')
        assert.deepEqual(surface.Shown.map(n => n.Id), ['a', 'b'])
    })

    it('unrelated_changes_do_not_reshow', () =>
    {
        const { session, surface, presenter } = Fixtures.Make()
        presenter.Bind()
        session.Select('a')
        session.Pin('b')
        assert.deepEqual(surface.Shown.map(n => n.Id), ['a'])
    })

    it('dispose_unsubscribes', () =>
    {
        const { session, surface, presenter } = Fixtures.Make()
        presenter.Bind()
        presenter.Dispose()
        session.Select('a')
        assert.deepEqual(surface.Shown, [])
    })
})
