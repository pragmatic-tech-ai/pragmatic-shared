import type { IncomingMessage, ServerResponse } from 'node:http'
import { JsonApi } from '../http/json-api.js'
import { HttpProblem } from '../http/http-problem.js'
import type { SessionRecord } from '../session/session-record.js'

/** What a route handler gets: the request and response, the route's params, the query, the authenticated session
 *  (null on a public route without one), the client address, and the JSON helpers bound to the route's body limit. */
export class RequestContext
{
    private static readonly StatusUnauthorized = 401
    private static readonly UnauthenticatedMessage = 'Not signed in'
    private static readonly NoteSeparator = '; '
    private static readonly Utf8 = 'utf8'
    private static readonly MissingParamMessage = 'Missing route parameter: '

    private auditNote: string | undefined

    public constructor(
        public readonly Request: IncomingMessage,
        public readonly Response: ServerResponse,
        public readonly Path: string,
        public readonly Params: ReadonlyMap<string, string>,
        public readonly Query: URLSearchParams,
        public readonly Session: SessionRecord | null,
        public readonly ClientAddress: string,
        public readonly BodyLimit: number,
        public readonly Body?: Buffer)
    {
    }

    /** The pre-read body as text; only valid when Body is set. */
    private get BodyText(): string
    {
        return this.Body!.toString(RequestContext.Utf8)
    }

    /** The note the audit entry of this request carries (what the operation kept or skipped; never secrets). */
    public get AuditNote(): string | undefined
    {
        return this.auditNote
    }

    public NoteAudit(note: string): void
    {
        this.auditNote = this.auditNote === undefined ? note : this.auditNote + RequestContext.NoteSeparator + note
    }

    /** A declared route parameter (the pattern guarantees it is present and non-empty). */
    public Param(name: string): string
    {
        const value = this.Params.get(name)
        if (value === undefined)
        {
            throw new Error(RequestContext.MissingParamMessage + name)
        }
        return value
    }

    /** The session, for handlers of Session routes; a 401 problem when there is none. */
    public RequireSession(): SessionRecord
    {
        if (this.Session === null)
        {
            throw new HttpProblem(RequestContext.StatusUnauthorized, RequestContext.UnauthenticatedMessage)
        }
        return this.Session
    }

    public async ReadJson(): Promise<unknown>
    {
        if (this.Body !== undefined)
        {
            return JsonApi.ParseJson(this.BodyText)
        }
        return JsonApi.ReadJson(this.Request, this.BodyLimit)
    }

    public async ReadJsonObject(): Promise<Record<string, unknown>>
    {
        return JsonApi.AsObject(await this.ReadJson())
    }

    /** The decoded form body of a RouteBody.Form route, within the route's body limit. */
    public async ReadForm(): Promise<URLSearchParams>
    {
        if (this.Body !== undefined)
        {
            return JsonApi.ParseForm(this.BodyText)
        }
        return JsonApi.ReadForm(this.Request, this.BodyLimit)
    }

    public WriteJson(status: number, body: unknown): void
    {
        JsonApi.WriteJson(this.Response, status, body)
    }
}
