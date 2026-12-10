import type { GraphTarget } from '@pragmatic-tech-ai/pragmatic-graph-contracts';
import type { CypherParamValue, CypherQueryPageDto, PageParams } from '@pragmatic-tech-ai/pragmatic-protocol/browser';

// What GraphCypherSource needs from its host: run a read-only Cypher query against the target
// environment's live graph and return one page. Injected, so the source stays free of how the
// environment is reached (an IPC bridge, a protocol client, a test fake).
export interface ICypherTransport
{
    Cypher(target: GraphTarget, cypher: string, params?: { readonly [k: string]: CypherParamValue }, page?: PageParams): Promise<CypherQueryPageDto>;
}
