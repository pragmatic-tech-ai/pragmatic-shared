import type { IncomingMessage } from 'node:http'
import type { SessionRecord } from './session-record.js'

/**
 * How a console authenticates a request bearing a service token into an automation SessionRecord. Host-free by design:
 * it names only node:http's IncomingMessage and app-host's own SessionRecord, so this lower layer declares the seam
 * while the console (the upper layer) supplies the implementation — no upward dependency, no OIDC/JWT type here.
 *
 * Authenticate returns the automation session when the request carries a valid service token, or null when it carries
 * none (so the gate falls through to its cookie path). A console builds the returned record's claims with
 * AutomationPrincipal.Mark and its Subject with AutomationPrincipal.ActorFor.
 */
export interface IServiceTokenAuthenticator
{
    Authenticate(req: IncomingMessage): Promise<SessionRecord | null>
}
