import type { IncomingMessage } from 'node:http'
import type { SessionStore } from './session-store.js'
import type { SessionCookie } from './session-cookie.js'
import type { SessionRecord } from './session-record.js'
import type { OidcTokenSet } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc'
import type { SessionTokenRetention } from '../oidc/tokens/session-token-retention.js'
import type { IServiceTokenAuthenticator } from './service-token-authenticator.js'

/**
 * The authentication step of the pipeline: the request's session, from its cookie. The token is never logged. An
 * application that retains its sign-ins' upstream tokens (opt-in) gives the gate a SessionTokenRetention; its route
 * handlers then reach the tokens through UpstreamTokens.
 */
export class SessionGate
{
    private static readonly CookieHeader = 'cookie'

    public constructor(public readonly Sessions: SessionStore, public readonly Cookie: SessionCookie, public readonly Tokens?: SessionTokenRetention, public readonly Services?: IServiceTokenAuthenticator)
    {
    }

    /** The bearer token the request's cookie carries, or null. */
    public Token(req: IncomingMessage): string | null
    {
        return this.Cookie.Read(req.headers[SessionGate.CookieHeader])
    }

    /** The request's live session: the service-token session when a service authenticator is wired and recognises the
     *  request, otherwise the session the cookie names, or null when neither applies. */
    public async Current(req: IncomingMessage): Promise<SessionRecord | null>
    {
        const service = await this.ServiceSession(req)
        if (service !== null)
        {
            return service
        }
        const token = this.Token(req)
        return token === null ? null : await this.Sessions.Validate(token)
    }

    /** The automation session a wired service authenticator makes of the request, or null (no authenticator, or it
     *  does not recognise the request). A SessionGate subclass may call this at the top of its own Current override. */
    protected async ServiceSession(req: IncomingMessage): Promise<SessionRecord | null>
    {
        return this.Services === undefined ? null : await this.Services.Authenticate(req)
    }

    /** The upstream tokens of the request's live session (refreshed when due); null when the application retains none,
     *  there is no live session, or its tokens are gone. */
    public async UpstreamTokens(req: IncomingMessage): Promise<OidcTokenSet | null>
    {
        const token = this.Token(req)
        if (this.Tokens === undefined || token === null || await this.Sessions.Validate(token) === null)
        {
            return null
        }
        return await this.Tokens.Current(req, token)
    }

    /** The ID token stored with the request's live session, as it was sealed: not refreshed, and possibly expired (an
     *  `id_token_hint` may be); undefined when the application retains none or there is no live session. */
    public async StoredIdToken(req: IncomingMessage): Promise<string | undefined>
    {
        const token = this.Token(req)
        if (this.Tokens === undefined || token === null || await this.Sessions.Validate(token) === null)
        {
            return undefined
        }
        return (await this.Tokens.Peek(token))?.IdToken
    }
}
