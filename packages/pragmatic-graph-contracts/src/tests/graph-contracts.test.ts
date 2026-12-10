import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GraphData, GraphTarget, IGraphLayout, IGraphSource, NodeGeometry } from '../index.js';

// The contracts are pure types; this proves the barrel exposes them and that a minimal
// structural source/layout satisfies the interfaces.
class StubSource implements IGraphSource
{
    public LoadGraph(_target: GraphTarget): Promise<GraphData>
    {
        return Promise.resolve({ Nodes: [], Edges: [] });
    }
}

class StubLayout implements IGraphLayout
{
    public Compute(): Map<string, NodeGeometry>
    {
        return new Map([['a', { Left: 0, Top: 0, Width: 1, Height: 1 }]]);
    }
}

describe('graph contracts', () =>
{
    it('lets a structural source and layout satisfy the interfaces', async () =>
    {
        assert.deepEqual((await new StubSource().LoadGraph({ Name: 'e', Source: 's' })).Nodes, []);
        assert.equal(new StubLayout().Compute().get('a')?.Width, 1);
    });
});
