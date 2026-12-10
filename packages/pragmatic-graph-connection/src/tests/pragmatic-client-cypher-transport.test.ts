import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CypherQueryPageDto, PageParams } from '@pragmatic-tech-ai/pragmatic-protocol/browser';
import { PragmaticClientCypherTransport } from '../transport/pragmatic-client-cypher-transport.js';

class FakeClient
{
    public Disposed = 0;
    public Query: { cypher: string; page: PageParams | undefined } | undefined;

    public CypherQuery(cypher: string, _params?: object, page?: PageParams): Promise<CypherQueryPageDto>
    {
        this.Query = { cypher, page };
        return Promise.resolve({ items: [], columns: [], truncated: false });
    }

    public DisposeAsync(): Promise<void>
    {
        this.Disposed += 1;
        return Promise.resolve();
    }
}

describe('PragmaticClientCypherTransport', () =>
{
    it('forwards the query to the client and disposes it on DisposeAsync', async () =>
    {
        const client = new FakeClient();
        const transport = new PragmaticClientCypherTransport(client);
        await transport.Cypher({ Name: 'env', Source: 'console' }, 'MATCH (n) RETURN n', undefined, { cursor: '1' });
        assert.deepEqual(client.Query, { cypher: 'MATCH (n) RETURN n', page: { cursor: '1' } });
        await transport.DisposeAsync();
        assert.equal(client.Disposed, 1);
    });
});
