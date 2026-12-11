import { describe, it } from 'node:test'
import * as assert from 'node:assert/strict'
import type { GraphData, GraphTarget, IGraphLayout, IGraphSource, NodeGeometry } from '@pragmatic-tech-ai/pragmatic-graph-contracts'
import { GraphViewerDocument } from '../graph-viewer-document.js'
import { GraphProjection } from '../services/graph-projection.js'

class FakeSource implements IGraphSource
{
    public constructor(private readonly data: GraphData)
    {
    }

    public LoadGraph(_target: GraphTarget): Promise<GraphData>
    {
        return Promise.resolve(this.data)
    }

    public LoadRoots(_target: GraphTarget): Promise<GraphData>
    {
        return Promise.resolve(this.data)
    }

    public LoadEntity(_target: GraphTarget, _nodeId: string): Promise<GraphData>
    {
        return Promise.resolve({ Nodes: [], Edges: [] })
    }

    public LoadAdjacency(_target: GraphTarget, _nodeId: string, _relationshipType?: string): Promise<GraphData>
    {
        return Promise.resolve({ Nodes: [], Edges: [] })
    }

    public RunQuery(_target: GraphTarget, _cypher: string): Promise<GraphData>
    {
        return Promise.resolve({ Nodes: [], Edges: [] })
    }
}

class FakeLayout implements IGraphLayout
{
    public Compute(nodes: readonly { Id: string }[]): Map<string, NodeGeometry>
    {
        const out = new Map<string, NodeGeometry>()
        nodes.forEach((n, i) => out.set(n.Id, { Left: i * 100, Top: 0, Width: 160, Height: 48 }))
        return out
    }
}

class ProjectionFixtures
{
    public static readonly Target: GraphTarget = { Name: 'env', Source: 'test' }
    public static readonly Data: GraphData = {
        Nodes: [
            { Id: 'a', Concept: 'actor', Label: 'A', Properties: {} },
            { Id: 'b', Concept: null, Label: 'B', Properties: {} },
        ],
        Edges: [{ From: 'a', Type: 'r', To: 'b' }],
    }
}

describe('GraphProjection', () =>
{
    it('Refresh loads through the source and projects nodes and connectors, leaving the document clean', async () =>
    {
        const projection = new GraphProjection(new FakeSource(ProjectionFixtures.Data), new FakeLayout(), ProjectionFixtures.Target)
        const doc = new GraphViewerDocument()
        doc.SetRefresher(projection)
        await doc.Refresh()
        assert.equal(doc.Nodes.Count, 2)
        assert.equal(doc.Connectors.Count, 1)
        assert.equal(doc.IsDirty, false)
    })

    it('Apply seeds the layout geometry as node visuals (synchronously)', () =>
    {
        // Asserted without yielding: after a tick the board's history capture evicts the visuals of
        // nodes that have no registered NodeSerializer (a pre-existing mural behavior the v1 viewer shares).
        const projection = new GraphProjection(new FakeSource(ProjectionFixtures.Data), new FakeLayout(), ProjectionFixtures.Target)
        const doc = new GraphViewerDocument()
        projection.Apply(ProjectionFixtures.Data, doc)
        assert.deepEqual(doc.GetNodeVisual('a'), { left: 0, top: 0, w: 160, h: 48 })
        assert.deepEqual(doc.GetNodeVisual('b'), { left: 100, top: 0, w: 160, h: 48 })
    })

    it('re-projecting replaces the previous content', async () =>
    {
        const projection = new GraphProjection(new FakeSource(ProjectionFixtures.Data), new FakeLayout(), ProjectionFixtures.Target)
        const doc = new GraphViewerDocument()
        await projection.Refresh(doc)
        await projection.Refresh(doc)
        assert.equal(doc.Nodes.Count, 2)
        assert.equal(doc.Connectors.Count, 1)
    })
})
