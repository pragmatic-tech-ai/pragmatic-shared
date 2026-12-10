import type { GraphTarget } from '@pragmatic-tech-ai/pragmatic-graph-contracts';
import type { CypherParamValue, CypherQueryPageDto, PageParams, PragmaticClient } from '@pragmatic-tech-ai/pragmatic-protocol/browser';
import type { ICypherTransport } from '../cypher-transport.js';

// A transport over a connected protocol client. A client is already bound to ONE environment, so
// the target the caller passes names which client to build, not which to query: it is not read here.
// The transport owns the client it wraps: DisposeAsync closes the underlying connection.
export class PragmaticClientCypherTransport implements ICypherTransport
{
    public constructor(private readonly client: Pick<PragmaticClient, 'CypherQuery' | 'DisposeAsync'>)
    {
    }

    public Cypher(_target: GraphTarget, cypher: string, params?: { readonly [k: string]: CypherParamValue }, page?: PageParams): Promise<CypherQueryPageDto>
    {
        return this.client.CypherQuery(cypher, params === undefined ? undefined : { ...params }, page);
    }

    public DisposeAsync(): Promise<void>
    {
        return this.client.DisposeAsync();
    }
}
