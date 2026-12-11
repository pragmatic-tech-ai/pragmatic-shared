import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GraphTarget } from '@pragmatic-tech-ai/pragmatic-graph-contracts';
import type { CypherCellDto, CypherParamValue, CypherQueryPageDto, PageParams } from '@pragmatic-tech-ai/pragmatic-protocol/browser';
import type { ICypherTransport } from '../cypher-transport.js';
import { GraphCypherSource } from '../graph-cypher-source.js';

// A fake transport that returns a scripted sequence of pages and records each call, so
// GraphCypherSource is tested without a live relay.
class FakeTransport implements ICypherTransport
{
    public readonly Calls: { cypher: string; params: { readonly [k: string]: CypherParamValue } | undefined; page: PageParams | undefined; target: GraphTarget }[] = [];

    public constructor(private readonly pages: CypherQueryPageDto[])
    {
    }

    public Cypher(target: GraphTarget, cypher: string, params?: { readonly [k: string]: CypherParamValue }, page?: PageParams): Promise<CypherQueryPageDto>
    {
        this.Calls.push({ cypher, params, page, target });
        // Page 0 for the first (cursorless) call, then follow nextCursor by index.
        const index = page?.cursor === undefined ? 0 : Number(page.cursor);
        return Promise.resolve(this.pages[index] ?? { items: [], columns: ['n'], truncated: false });
    }
}

class Cells
{
    public static readonly Target: GraphTarget = { Name: 'env', Source: 'console' };

    public static Node(id: string, concept: string, label: string, refs: { [k: string]: string[] } = {}, fields: { [k: string]: unknown } = {}): CypherCellDto[]
    {
        return [{ $node: { id, concept, label, fields, refs } } as unknown as CypherCellDto];
    }
}

describe('GraphCypherSource.LoadGraph', () =>
{
    it('maps paged node cells into nodes and their refs into edges, following the cursor', async () =>
    {
        const transport = new FakeTransport([
            { items: [Cells.Node('a', 'actor', 'Alice', { knows: ['b'] })], columns: ['n'], truncated: false, nextCursor: '1' },
            { items: [Cells.Node('b', 'actor', 'Bob')], columns: ['n'], truncated: false },
        ]);

        const data = await new GraphCypherSource(transport).LoadGraph(Cells.Target);

        assert.deepEqual(data.Nodes.map(node => node.Id).sort(), ['a', 'b']);
        const alice = data.Nodes.find(node => node.Id === 'a');
        assert.equal(alice?.Concept, 'actor');
        assert.equal(alice?.Label, 'Alice');
        assert.deepEqual(data.Edges, [{ From: 'a', Type: 'knows', To: 'b' }]);
        assert.equal(transport.Calls.length, 2);
        assert.equal(transport.Calls[0].cypher, 'MATCH (n) RETURN n');
        assert.equal(transport.Calls[0].page, undefined);
        assert.deepEqual(transport.Calls[1].page, { cursor: '1' });
        assert.equal(transport.Calls[1].target, Cells.Target);
    });

    it('returns empty GraphData for an empty graph', async () =>
    {
        const source = new GraphCypherSource(new FakeTransport([{ items: [], columns: ['n'], truncated: false }]));
        const data = await source.LoadGraph(Cells.Target);
        assert.deepEqual(data.Nodes, []);
        assert.deepEqual(data.Edges, []);
    });

    it('skips rows that are not node cells', async () =>
    {
        const source = new GraphCypherSource(new FakeTransport([{ items: [[42 as unknown as CypherCellDto]], columns: ['n'], truncated: false }]));
        const data = await source.LoadGraph(Cells.Target);
        assert.deepEqual(data.Nodes, []);
    });
});

describe('GraphCypherSource.LoadRoots', () =>
{
    it('load_roots_returns_only_unanchored_nodes', async () =>
    {
        // The server evaluates the roots Cypher; the fake returns only what that query would match.
        const transport = new FakeTransport([
            { items: [Cells.Node('a', 'actor', 'Alice', { knows: ['b'] })], columns: ['n'], truncated: false, nextCursor: '1' },
            { items: [Cells.Node('c', 'actor', 'Carol')], columns: ['n'], truncated: false },
        ]);

        const data = await new GraphCypherSource(transport).LoadRoots(Cells.Target);

        assert.deepEqual(data.Nodes.map(node => node.Id).sort(), ['a', 'c']);
        assert.deepEqual(data.Edges, [{ From: 'a', Type: 'knows', To: 'b' }]);
        assert.equal(transport.Calls.length, 2);
        assert.equal(transport.Calls[0].cypher, 'MATCH (n) WHERE NOT ()-->(n) RETURN n');
        assert.equal(transport.Calls[0].page, undefined);
        assert.deepEqual(transport.Calls[1].page, { cursor: '1' });
    });
});

class GraphCypherSourceAdjacencyPage
{
    // The server evaluates the adjacency Cypher; the fake returns the source (with its outgoing refs)
    // and a neighbor that points back at it.
    public static readonly Page: CypherQueryPageDto = {
        items: [
            Cells.Node('s', 'actor', 'Source', { knows: ['n1'], owns: ['n2'] }),
            Cells.Node('n1', 'actor', 'N1', { follows: ['s'], other: ['z'] }),
            Cells.Node('n2', 'actor', 'N2'),
        ],
        columns: ['n'],
        truncated: false,
    };
}

describe('GraphCypherSource.LoadAdjacency', () =>
{
    it('load_adjacency_filters_by_type_when_given', async () =>
    {
        const unfiltered = new FakeTransport([GraphCypherSourceAdjacencyPage.Page]);
        const all = await new GraphCypherSource(unfiltered).LoadAdjacency(Cells.Target, 's');
        assert.match(unfiltered.Calls[0].cypher, /\$nodeId/);
        assert.doesNotMatch(unfiltered.Calls[0].cypher, /relationshipType/);
        assert.deepEqual(unfiltered.Calls[0].params, { nodeId: 's' });
        assert.deepEqual(all.Nodes.map(node => node.Id).sort(), ['n1', 'n2']);
        assert.deepEqual(all.Edges.map(edge => edge.Type).sort(), ['follows', 'knows', 'owns']);

        const typed = new FakeTransport([GraphCypherSourceAdjacencyPage.Page]);
        const only = await new GraphCypherSource(typed).LoadAdjacency(Cells.Target, 's', 'knows');
        assert.match(typed.Calls[0].cypher, /\$relationshipType/);
        assert.deepEqual(typed.Calls[0].params, { nodeId: 's', relationshipType: 'knows' });
        assert.deepEqual(only.Edges, [{ From: 's', Type: 'knows', To: 'n1' }]);
    });
});

describe('GraphCypherSource.RunQuery', () =>
{
    it('run_query_decodes_node_results', async () =>
    {
        const transport = new FakeTransport([
            { items: [Cells.Node('a', 'actor', 'Alice', { knows: ['b'] })], columns: ['n'], truncated: false, nextCursor: '1' },
            { items: [Cells.Node('b', 'actor', 'Bob')], columns: ['n'], truncated: false },
        ]);
        const caller = 'MATCH (n:actor) WHERE n.name = "x" RETURN n LIMIT 7';

        const data = await new GraphCypherSource(transport).RunQuery(Cells.Target, caller);

        assert.equal(transport.Calls[0].cypher, caller);
        assert.equal(transport.Calls[1].cypher, caller);
        assert.deepEqual(data.Nodes.map(node => node.Id).sort(), ['a', 'b']);
        assert.deepEqual(data.Edges, [{ From: 'a', Type: 'knows', To: 'b' }]);
    });
});

describe('GraphCypherSource properties', () =>
{
    it('unwraps_field_snapshots_to_bare_scalars', async () =>
    {
        const wrapper = (value: unknown): unknown => ({ value, definitionOrigin: 'Component', valueOrigin: 'Component' });
        const transport = new FakeTransport([
            { items: [Cells.Node('a', 'actor', 'Alice', {}, { name: wrapper('Al'), age: wrapper(7), none: wrapper(null) })], columns: ['n'], truncated: false },
        ]);
        const data = await new GraphCypherSource(transport).LoadGraph(Cells.Target);
        assert.deepEqual(data.Nodes[0].Properties, { name: 'Al', age: 7 });
    });
});

describe('GraphCypherSource.LoadEntity', () =>
{
    it('load_entity_fetches_full_node_by_id_with_its_outgoing_edges', async () =>
    {
        const transport = new FakeTransport([
            { items: [Cells.Node('p1', 'contoso.Product', 'Widget', { madeBy: ['v1'] }, { sku: { value: 'W-1', definitionOrigin: 'C', valueOrigin: 'C' } })], columns: ['n'], truncated: false },
        ]);

        const data = await new GraphCypherSource(transport).LoadEntity(Cells.Target, 'p1');

        assert.equal(transport.Calls.length, 1);
        assert.match(transport.Calls[0].cypher, /WHERE s\.id = \$nodeId RETURN s AS n/);
        assert.deepEqual(transport.Calls[0].params, { nodeId: 'p1' });
        assert.deepEqual(data.Nodes.map(node => node.Id), ['p1']);
        assert.deepEqual(data.Nodes[0].Properties, { sku: 'W-1' });
        assert.deepEqual(data.Edges, [{ From: 'p1', Type: 'madeBy', To: 'v1' }]);
    });
});
