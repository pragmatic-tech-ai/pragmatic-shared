import { describe, it } from 'node:test'
import * as assert from 'node:assert/strict'
import { GraphViewerDocument } from '../graph-viewer-document.js'

describe('GraphViewerDocument', () =>
{
    it('is an in-memory IDocument whose Save persists nothing and does not throw', () =>
    {
        const doc = new GraphViewerDocument()
        assert.equal(typeof doc.Id, 'string')
        assert.equal(typeof doc.Title, 'string')
        assert.equal(typeof doc.IsDirty, 'boolean')
        assert.equal(doc.Storage, undefined)

        assert.doesNotThrow(() => doc.Save())

        assert.equal(doc.Storage, undefined)
        assert.equal(doc.IsDirty, false)
    })

    it('has a settable Title', () =>
    {
        const doc = new GraphViewerDocument()
        doc.Title = 'tenant graph'
        assert.equal(doc.Title, 'tenant graph')
    })
})
