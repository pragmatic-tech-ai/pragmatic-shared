import { describe, it } from 'node:test'
import * as assert from 'node:assert/strict'
import type { GraphEdgeData, GraphNodeData, IGraphLayout, NodeGeometry } from '@pragmatic-tech-ai/pragmatic-graph-contracts'
import { GraphSession } from '../../graph-session.js'
import { GraphViewerDocument } from '../../graph-viewer-document.js'
import { GraphSessionPresenter } from '../graph-session-presenter.js'

// Places each node on a row by its index unless an existing geometry is supplied for it; records
// the `existing` map of every call so tests can assert what the presenter fed back.
class FakeLayout implements IGraphLayout
{
    public readonly ExistingCalls: ReadonlyMap<string, NodeGeometry>[] = []

    public Compute(nodes: readonly GraphNodeData[], _edges: readonly GraphEdgeData[], existing?: ReadonlyMap<string, NodeGeometry>): Map<string, NodeGeometry>
    {
        this.ExistingCalls.push(new Map(existing ?? []))
        const out = new Map<string, NodeGeometry>()
        nodes.forEach((n, i) => out.set(n.Id, existing?.get(n.Id) ?? { Left: i * 100, Top: 0, Width: 160, Height: 48 }))
        return out
    }
}

class Fixtures
{
    public static Node(id: string): GraphNodeData
    {
        return { Id: id, Concept: 'actor', Label: id.toUpperCase(), Properties: {} }
    }
}

describe('GraphSessionPresenter', () =>
{
    it('binds_working_set_to_document', () =>
    {
        const session = new GraphSession()
        session.Seed({ Nodes: [Fixtures.Node('a'), Fixtures.Node('b')], Edges: [{ From: 'a', Type: 'r', To: 'b' }] })
        const doc = new GraphViewerDocument()
        new GraphSessionPresenter(session, doc, new FakeLayout()).Bind()
        assert.equal(doc.Nodes.Count, 2)
        assert.equal(doc.Connectors.Count, 1)
        assert.equal(doc.GetNodeVisual('b')?.left, 100)
        assert.equal(doc.IsDirty, false)
    })

    it('reprojects_on_change', () =>
    {
        const session = new GraphSession()
        session.Seed({ Nodes: [Fixtures.Node('a')], Edges: [] })
        const doc = new GraphViewerDocument()
        new GraphSessionPresenter(session, doc, new FakeLayout()).Bind()
        assert.equal(doc.Nodes.Count, 1)
        session.AddExpansion('a', { Nodes: [Fixtures.Node('b')], Edges: [{ From: 'a', Type: 'r', To: 'b' }] })
        assert.equal(doc.Nodes.Count, 2)
        assert.equal(doc.Connectors.Count, 1)
        session.Collapse('a')
        assert.equal(doc.Nodes.Count, 1)
        assert.equal(doc.Connectors.Count, 0)
    })

    it('preserves_existing_geometry', () =>
    {
        const session = new GraphSession()
        session.Seed({ Nodes: [Fixtures.Node('a')], Edges: [] })
        const doc = new GraphViewerDocument()
        const layout = new FakeLayout()
        new GraphSessionPresenter(session, doc, layout).Bind()
        doc.SetNodeVisual('a', { left: 500, top: 300, w: 160, h: 48 })
        session.AddExpansion('a', { Nodes: [Fixtures.Node('b')], Edges: [] })
        const fed = layout.ExistingCalls[layout.ExistingCalls.length - 1]
        assert.deepEqual(fed.get('a'), { Left: 500, Top: 300, Width: 160, Height: 48 })
        assert.equal(doc.GetNodeVisual('a')?.left, 500)
        assert.equal(doc.GetNodeVisual('a')?.top, 300)
        assert.ok(doc.GetNodeVisual('b') !== undefined)
    })

    it('dispose_stops_reprojection', () =>
    {
        const session = new GraphSession()
        session.Seed({ Nodes: [Fixtures.Node('a')], Edges: [] })
        const doc = new GraphViewerDocument()
        const presenter = new GraphSessionPresenter(session, doc, new FakeLayout())
        presenter.Bind()
        assert.equal(session.Changed.subscriberCount, 1)
        presenter.Dispose()
        assert.equal(session.Changed.subscriberCount, 0)
        session.AddExpansion('a', { Nodes: [Fixtures.Node('b')], Edges: [] })
        assert.equal(doc.Nodes.Count, 1)
    })

    it('bind_is_idempotent', () =>
    {
        const session = new GraphSession()
        session.Seed({ Nodes: [Fixtures.Node('a')], Edges: [] })
        const layout = new FakeLayout()
        const presenter = new GraphSessionPresenter(session, new GraphViewerDocument(), layout)
        presenter.Bind()
        presenter.Bind()
        assert.equal(session.Changed.subscriberCount, 1)
        const before = layout.ExistingCalls.length
        session.Pin('a')
        assert.equal(layout.ExistingCalls.length, before + 1)
    })

    it('bind_after_dispose_resubscribes', () =>
    {
        const session = new GraphSession()
        session.Seed({ Nodes: [Fixtures.Node('a')], Edges: [] })
        const doc = new GraphViewerDocument()
        const presenter = new GraphSessionPresenter(session, doc, new FakeLayout())
        presenter.Bind()
        presenter.Dispose()
        presenter.Bind()
        assert.equal(session.Changed.subscriberCount, 1)
        session.AddExpansion('a', { Nodes: [Fixtures.Node('b')], Edges: [] })
        assert.equal(doc.Nodes.Count, 2)
    })
})
