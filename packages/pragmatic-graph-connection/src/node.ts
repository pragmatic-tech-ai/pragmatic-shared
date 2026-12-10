import { NodeClientWiring, PragmaticClient } from '@pragmatic-tech-ai/pragmatic-protocol';
import { PragmaticClientCypherTransport } from './transport/pragmatic-client-cypher-transport.js';

export * from './index.js';

// The Node entry: dials an environment's WebSocket with the ws-backed protocol client and wraps
// it as a Cypher transport. The caller owns the result: DisposeAsync closes the connection. Browsers use the root entry and supply their own dialer.
export class NodeCypherTransportFactory
{
    public static async ConnectAsync(url: string, bearerToken?: string): Promise<PragmaticClientCypherTransport>
    {
        // Install only assigns the protocol's stateless ws dialer factory, so repeating it on every connect is harmless.
        NodeClientWiring.Install();
        const client = await PragmaticClient.ConnectAsync(url, bearerToken === undefined ? undefined : { bearerToken });
        return new PragmaticClientCypherTransport(client);
    }
}
