import { describe, it } from 'node:test'
import * as assert from 'node:assert/strict'
import { GraphNodeEntityReader } from '../graph-node-entity-reader.js'

describe('GraphNodeEntityReader', () =>
{
    it('maps_fields_and_outgoing_edges', () =>
    {
        const node = { Id: 'p1', Concept: 'contoso.Product', Label: 'W', Properties: { sku: 'W-1', n: 3 } }
        const reader = new GraphNodeEntityReader(node, [
            { From: 'p1', Type: 'madeBy', To: 'v1' },
            { From: 'other', Type: 'madeBy', To: 'v2' },
            { From: 'p1', Type: 'sells', To: 'v3' },
        ])
        assert.equal(reader.id, 'p1')
        assert.equal(reader.concept, 'contoso.Product')
        assert.deepEqual(reader.targets('madeBy'), ['v1'])
        assert.deepEqual(reader.targets('absent'), [])
        assert.equal(reader.field('sku'), 'W-1')
        assert.equal(reader.field('nope'), undefined)
        assert.deepEqual(reader.fieldNames(), ['sku', 'n'])
    })

    it('null_concept_reads_as_empty', () =>
    {
        assert.equal(new GraphNodeEntityReader({ Id: 'a', Concept: null, Label: 'A', Properties: {} }, []).concept, '')
    })
})
