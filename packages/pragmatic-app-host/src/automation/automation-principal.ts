import type { SessionRecord } from '../session/session-record.js'
import type { SessionClaims } from '../session/session-claims.js'

/** The service-principal vocabulary for automation sessions: how an automation session is marked, recognised, and
 *  named in the audit. A console stamps an automation session's claims with Mark; the pipeline recognises it with
 *  IsService; the audit names it with ActorFor (`agent:<id>`, never the owner). Static only — pure vocabulary. */
export class AutomationPrincipal
{
    private static readonly PrincipalClaim = 'pragmatic_principal'
    private static readonly ServiceValue = 'service'
    private static readonly AgentActorPrefix = 'agent:'
    private static readonly NotServiceMessage = 'Not a service principal session; subject is: '

    /** True iff the session exists and its `pragmatic_principal` claim is `service` (an automation session). */
    public static IsService(session: SessionRecord | null): boolean
    {
        return session !== null && session.Claims.First(AutomationPrincipal.PrincipalClaim) === AutomationPrincipal.ServiceValue
    }

    /** Stamp claims as an automation session's: `pragmatic_principal: ['service']`, leaving every other claim intact. */
    public static Mark(claims: SessionClaims): SessionClaims
    {
        return claims.With(AutomationPrincipal.PrincipalClaim, [AutomationPrincipal.ServiceValue])
    }

    /** The audit subject for a service principal: `agent:<clientId>`. */
    public static ActorFor(clientId: string): string
    {
        return AutomationPrincipal.AgentActorPrefix + clientId
    }

    /** The client id of a service session (its Subject is `agent:<id>`); throws for any other subject. */
    public static IdOf(session: SessionRecord): string
    {
        if (!session.Subject.startsWith(AutomationPrincipal.AgentActorPrefix))
        {
            throw new Error(AutomationPrincipal.NotServiceMessage + session.Subject)
        }
        return session.Subject.slice(AutomationPrincipal.AgentActorPrefix.length)
    }
}
