import { describe, it } from 'node:test'
import * as assert from 'node:assert/strict'
import { BoardDocument } from '@pragmatic-tech-ai/mural/framework'
import type { GraphData } from '@pragmatic-tech-ai/pragmatic-graph-contracts'
import { GraphNodeVM } from '../graph-node-vm.js'
import { GraphBoardProjector } from '../services/graph-board-projector.js'

class ProjectorFixtures
{
    public static readonly Two: GraphData = {
        Nodes: [
            { Id: 'a', Concept: 'actor', Label: 'Alice', Properties: {} },
            { Id: 'b', Concept: 'actor', Label: 'Bob', Properties: {} },
        ],
        Edges: [{ From: 'a', Type: 'knows', To: 'b' }],
    }
}

class KeyFieldFixtures
{
    public static KeyFieldFor(properties: Record<string, string | number | boolean>): string
    {
        const doc = new BoardDocument()
        new GraphBoardProjector().Project({ Nodes: [{ Id: 'n', Concept: 'c', Label: 'L', Properties: properties }], Edges: [] }, doc)
        return (doc.Nodes.ToArray()[0] as GraphNodeVM).KeyField
    }
}

describe('GraphBoardProjector key field', () =>
{
    it('prefers_name_over_other_properties', () =>
    {
        assert.equal(KeyFieldFixtures.KeyFieldFor({ sku: 'W1', name: 'Widget' }), 'Widget')
    })

    it('falls_back_to_first_property', () =>
    {
        assert.equal(KeyFieldFixtures.KeyFieldFor({ sku: 'W1' }), 'W1')
    })

    it('is_empty_without_properties', () =>
    {
        assert.equal(KeyFieldFixtures.KeyFieldFor({}), '')
    })

    it('matches_preferred_keys_case_insensitively_and_stringifies', () =>
    {
        assert.equal(KeyFieldFixtures.KeyFieldFor({ id: 1, Title: 7 }), '7')
    })
})

describe('GraphBoardProjector.Project', () =>
{
    it('adds a GraphNodeVM per node (Id/Label/Concept) and a connector per edge', () =>
    {
        const doc = new BoardDocument()
        new GraphBoardProjector().Project(ProjectorFixtures.Two, doc)

        assert.equal(doc.Nodes.Count, 2)
        const vms = doc.Nodes.ToArray() as GraphNodeVM[]
        assert.deepEqual(vms.map(v => v.Id).sort(), ['a', 'b'])
        assert.equal(vms.find(v => v.Id === 'a')?.Label, 'Alice')
        assert.equal(vms.find(v => v.Id === 'a')?.Concept, 'actor')
        assert.equal(doc.Connectors.Count, 1)
        assert.equal(doc.Connectors.ToArray()[0]?.LabelText, 'knows')
    })

    it('empty graph -> no nodes, no connectors', () =>
    {
        const doc = new BoardDocument()
        new GraphBoardProjector().Project({ Nodes: [], Edges: [] }, doc)
        assert.equal(doc.Nodes.Count, 0)
        assert.equal(doc.Connectors.Count, 0)
    })

    it('skips a dangling edge whose endpoint is absent', () =>
    {
        const doc = new BoardDocument()
        new GraphBoardProjector().Project(
            { Nodes: [{ Id: 'a', Concept: null, Label: 'A', Properties: {} }], Edges: [{ From: 'a', Type: 'x', To: 'ghost' }] },
            doc)
        assert.equal(doc.Nodes.Count, 1)
        assert.equal(doc.Connectors.Count, 0)
    })

    it('projects a self-edge and a duplicate pair as distinct connectors', () =>
    {
        const doc = new BoardDocument()
        const d: GraphData = {
            Nodes: [
                { Id: 'a', Concept: null, Label: 'A', Properties: {} },
                { Id: 'b', Concept: null, Label: 'B', Properties: {} },
            ],
            Edges: [
                { From: 'a', Type: 'self', To: 'a' },
                { From: 'a', Type: 'r', To: 'b' },
                { From: 'a', Type: 'r2', To: 'b' },
            ],
        }
        new GraphBoardProjector().Project(d, doc)
        assert.equal(doc.Connectors.Count, 3)
    })
})
