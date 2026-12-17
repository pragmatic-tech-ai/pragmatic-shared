import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import type { Duplex } from 'node:stream'
import { WebSocketServer } from 'ws'
import type { WebSocket } from 'ws'
import type { AppHostConfig } from './app-host-config.js'
import { HealthEndpoint } from './health-endpoint.js'
import type { RouteTable, Route, SocketRoute } from '../routing/route-table.js'
import { RouteAuth, RouteBody } from '../routing/route.js'
import { RequestContext } from '../routing/request-context.js'
import { SocketContext } from '../routing/socket-context.js'
import { OriginGuard } from '../guards/origin-guard.js'
import { ClientAddress } from '../guards/client-address.js'
import { JsonApi } from '../http/json-api.js'
import { HttpMethod, HttpMethods } from '../http/http-method.js'
import { ProblemMapper } from '../http/problem-mapper.js'
import { BodyTooLargeError } from '../http/body-too-large-error.js'
import { AuthorizationOutcome, ClaimsAuthorizer } from '../authz/claims-authorizer.js'
import { AutomationPrincipal } from '../automation/automation-principal.js'
import { AutomationCeiling } from '../automation/automation-ceiling.js'
import { RouteCatalogue } from '../automation/route-catalogue.js'
import { GateDecisionKind } from '../automation/automation-gate.js'
import type { AutomationGate, GateDecision } from '../automation/automation-gate.js'
import { ApprovalStatus } from '../automation/approval.js'
import type { Approval } from '../automation/approval.js'
import { ApprovalNotifyError } from '../automation/approval-notifier.js'
import { AuditEntry } from '../audit/audit-entry.js'
import type { AuditTrail } from '../audit/audit-trail.js'
import type { SessionGate } from '../session/session-gate.js'
import type { SessionRecord } from '../session/session-record.js'
import type { WsTicketStore } from '../session/ws-ticket-store.js'
import type { MuralBundle } from '../bundle/mural-bundle.js'
import { RateLimiter } from '../limits/rate-limiter.js'
import { InMemoryThrottleRepository } from '../limits/throttle-repository.js'

/** The collaborators of an AppHost. Only Routes is required. */
export interface AppHostModules
{
    Routes: RouteTable
    /** Authentication: needed by Session routes (without it every Session route answers 401). */
    Sessions?: SessionGate
    /** Default: a ClaimsAuthorizer on the `roles` and `app_roles` claims. */
    Authorizer?: ClaimsAuthorizer
    /** Without it nothing is audited. */
    Audit?: AuditTrail
    /** The UI; without it non-API paths are 404. */
    Bundle?: MuralBundle
    /** Default: a mapper with no domain table that logs to console.error. */
    Problems?: ProblemMapper
    /** Limits refused unauthenticated mutations per client address (they are audited as anonymous). Default: in memory,
     *  30 per minute, one minute lockout. */
    DenialLimiter?: RateLimiter
    /** Optional: limits every API request per client address. */
    ApiLimiter?: RateLimiter
    /** Authenticates Session socket upgrades (a single-use ticket in the subprotocol). */
    Tickets?: WsTicketStore
    /** The automation permission gate: with it a service principal's governed mutation is decided (run, refuse, queue
     *  for approval, or redeem an approval) instead of hitting the plain ceiling wall. */
    Automation?: AutomationGate
}

/**
 * The server of a Mural application: node:http plus WebSocket upgrades, one ordered pipeline for every request:
 * health -> allowed Host -> body type -> Origin (mutations) -> authentication -> authorization -> route -> UI bundle.
 * Security headers go on every response. A refused mutation is audited (as anonymous before authentication, under the
 * denial rate limit); an authorized mutation is audited once, after its response, with its final status; Close awaits
 * the writes still running.
 */
export class AppHost
{
    private static readonly BaseUrl = 'http://localhost'
    private static readonly RootPath = '/'
    private static readonly ErrorField = 'error'
    private static readonly ForbiddenHostMessage = 'Forbidden host'
    private static readonly UnsupportedMediaMessage = 'Content-Type must be application/json'
    private static readonly BadOriginMessage = 'Cross-origin request refused'
    private static readonly UnauthenticatedMessage = 'Not signed in'
    private static readonly ForbiddenMessage = 'Forbidden'
    private static readonly NotFoundMessage = 'Not found'
    private static readonly BadRequestMessage = 'Bad request'
    private static readonly MethodNotAllowedMessage = 'Method not allowed'
    private static readonly AutomationForbiddenError = 'automation_forbidden'
    private static readonly AutomationActionField = 'action'
    private static readonly AutomationCeilingField = 'ceiling'
    private static readonly ReasonField = 'reason'
    private static readonly ApprovalField = 'approval'
    private static readonly IdField = 'id'
    private static readonly StatusField = 'status'
    private static readonly ExpiresAtField = 'expiresAt'
    private static readonly LinkField = 'link'
    private static readonly ApprovalConflictError = 'approval_conflict'
    private static readonly ApprovalHeader = 'pragmatic-approval'
    private static readonly NoteApproval = 'approval '
    private static readonly NoteQueued = ' queued'
    private static readonly NoteSeparator = ': '
    private static readonly TooManyRequestsMessage = 'Too many requests'
    private static readonly NotListeningMessage = 'AppHost is not listening'
    private static readonly TextPlainType = 'text/plain; charset=utf-8'
    private static readonly ContentTypeHeader = 'Content-Type'
    private static readonly RetryAfterHeader = 'Retry-After'
    private static readonly AllowHeader = 'Allow'
    private static readonly AllowSeparator = ', '
    private static readonly ProtocolHeader = 'sec-websocket-protocol'
    private static readonly ProtocolSeparator = ','
    private static readonly UpgradeEvent = 'upgrade'
    private static readonly ErrorEvent = 'error'
    private static readonly CloseEvent = 'close'
    private static readonly StatusNoContent = 204
    private static readonly StatusBadRequest = 400
    private static readonly StatusUnauthorized = 401
    private static readonly StatusAccepted = 202
    private static readonly StatusForbidden = 403
    private static readonly StatusConflict = 409
    private static readonly StatusNotFound = 404
    private static readonly StatusMethodNotAllowed = 405
    private static readonly StatusTooLarge = 413
    private static readonly StatusUnsupported = 415
    private static readonly StatusTooManyRequests = 429
    private static readonly DenialMaxHits = 30
    private static readonly DenialWindowMs = 60_000
    private static readonly DenialLockoutMs = 60_000
    private static readonly DenialLimiterName = 'denials'
    private static readonly LogPrefix = '[app-host]'
    private static readonly NotifyDroppedReason = 'dropped: notifications already in flight: '
    private static readonly NotifyTimedOutReason = 'timed out after '
    private static readonly NotifyMillisecondsSuffix = ' ms'

    private readonly health = new HealthEndpoint()
    private readonly origins: OriginGuard
    private readonly addresses: ClientAddress
    private readonly authorizer: ClaimsAuthorizer
    private readonly problems: ProblemMapper
    private readonly denials: RateLimiter
    private readonly sockets = new Set<WebSocket>()
    private readonly wss: WebSocketServer
    private server: Server | undefined
    private ready = true
    private notificationsInFlight = 0

    public constructor(private readonly config: AppHostConfig, private readonly modules: AppHostModules)
    {
        this.origins = new OriginGuard(config.TrustedProxy)
        this.addresses = new ClientAddress(config.TrustedProxy)
        this.authorizer = modules.Authorizer ?? new ClaimsAuthorizer()
        this.problems = modules.Problems ?? new ProblemMapper(err => console.error(AppHost.LogPrefix, err))
        this.denials = modules.DenialLimiter ?? new RateLimiter(new InMemoryThrottleRepository(), { Name: AppHost.DenialLimiterName, MaxHits: AppHost.DenialMaxHits, WindowMs: AppHost.DenialWindowMs, LockoutMs: AppHost.DenialLockoutMs })
        this.wss = new WebSocketServer({ noServer: true, handleProtocols: protocols => AppHost.FirstProtocol(protocols) })
        // Fail closed at wiring time: once a gate decides governed mutations it reads each route's catalogue id and
        // ceiling, so an incomplete or ambiguous catalogue must never reach it. Without a gate the per-request wall
        // handles un-ceilinged routes, so the assertion is scoped to the gate being present.
        if (modules.Automation !== undefined)
        {
            RouteCatalogue.AssertComplete(modules.Routes.All())
        }
    }

    /** Readiness for /readyz (liveness is always ok while the process serves). */
    public SetReady(ready: boolean): void
    {
        this.ready = ready
    }

    public async Listen(port: number, host?: string): Promise<void>
    {
        const handler = (req: IncomingMessage, res: ServerResponse): void =>
        {
            void this.Handle(req, res)
        }
        const tls = this.config.Tls
        const server: Server = tls === undefined ? createServer(handler) : createHttpsServer({ key: tls.Key, cert: tls.Cert }, handler)
        server.on(AppHost.UpgradeEvent, (req: IncomingMessage, socket: Duplex, head: Buffer) =>
        {
            void this.Upgrade(req, socket, head)
        })
        await new Promise<void>((resolve, reject) =>
        {
            server.once(AppHost.ErrorEvent, reject)
            server.listen(port, host, () =>
            {
                server.off(AppHost.ErrorEvent, reject)
                resolve()
            })
        })
        this.server = server
    }

    public Address(): { address: string, port: number }
    {
        const address = this.server?.address() as AddressInfo | null | undefined
        if (address === null || address === undefined)
        {
            throw new Error(AppHost.NotListeningMessage)
        }
        return { address: address.address, port: address.port }
    }

    /** Stops accepting, closes every socket and connection, and resolves once no audit write is still running. */
    public async Close(): Promise<void>
    {
        for (const socket of this.sockets)
        {
            socket.terminate()
        }
        this.sockets.clear()
        const server = this.server
        this.server = undefined
        if (server !== undefined)
        {
            const closed = new Promise<void>(resolve => server.close(() => resolve()))
            server.closeAllConnections()
            await closed
        }
        this.wss.close()
        await this.modules.Audit?.Drain()
    }

    private async Handle(req: IncomingMessage, res: ServerResponse): Promise<void>
    {
        // Set only once an authorized mutation reaches its handler; the single emit site is the finally below, so a
        // handler that returns OR throws is audited exactly once, on its final status.
        let audited: { Actor: string, Method: string, Path: string, Context: RequestContext } | undefined
        // The approval a supervised run reserved; settled in the finally on the final response status: committed when
        // the action succeeded (status < 400), released otherwise, so a failed action keeps its approval for a retry.
        let reserved: string | undefined
        try
        {
            this.config.Security.Apply(res)
            const method = (req.method ?? HttpMethod.Get).toUpperCase()
            const url = AppHost.ParseTarget(req)
            if (url === null)
            {
                this.Refuse(req, res, AppHost.StatusBadRequest, AppHost.BadRequestMessage)
                return
            }
            const path = url.pathname
            const probe = this.health.Handle(method, path, this.ready)
            if (probe !== null)
            {
                JsonApi.Drain(req)
                res.writeHead(probe.Status, { [AppHost.ContentTypeHeader]: AppHost.TextPlainType })
                res.end(probe.Body)
                return
            }
            if (!this.config.AllowedHosts.Allows(req))
            {
                this.Refuse(req, res, AppHost.StatusForbidden, AppHost.ForbiddenHostMessage)
                return
            }
            const match = this.modules.Routes.Match(method, path)
            if (JsonApi.HasBody(req) && !AppHost.AcceptsBody(req, match.Route?.Definition.Body ?? RouteBody.Json))
            {
                this.Refuse(req, res, AppHost.StatusUnsupported, AppHost.UnsupportedMediaMessage)
                return
            }
            const address = this.addresses.Of(req)
            const mutating = HttpMethods.IsMutating(method)
            const isApi = path.startsWith(this.config.ApiPrefix) || match.Route !== undefined || match.AllowedMethods.length > 0
            if (isApi && this.modules.ApiLimiter !== undefined)
            {
                const decision = await this.modules.ApiLimiter.Hit(address)
                if (!decision.Allowed)
                {
                    this.WriteTooMany(req, res, decision.RetryAfterSeconds())
                    return
                }
            }
            if (mutating && !this.origins.Allows(req))
            {
                await this.RefuseAnonymous(req, res, address, method, path, AppHost.StatusForbidden, AppHost.BadOriginMessage)
                return
            }
            const route = match.Route
            if (route === undefined)
            {
                this.Unrouted(req, res, path, isApi, match.AllowedMethods)
                return
            }
            const session = this.modules.Sessions === undefined ? null : await this.modules.Sessions.Current(req)
            const outcome = this.authorizer.Authorize(route.Definition, session)
            if (outcome === AuthorizationOutcome.Unauthenticated)
            {
                if (mutating)
                {
                    await this.RefuseAnonymous(req, res, address, method, path, AppHost.StatusUnauthorized, AppHost.UnauthenticatedMessage)
                    return
                }
                this.Refuse(req, res, AppHost.StatusUnauthorized, AppHost.UnauthenticatedMessage)
                return
            }
            if (outcome === AuthorizationOutcome.Forbidden)
            {
                this.Refuse(req, res, AppHost.StatusForbidden, AppHost.ForbiddenMessage)
                if (mutating)
                {
                    await this.Record(this.ActorOf(session), method, path, AppHost.StatusForbidden, undefined)
                }
                return
            }
            // The automation-ceiling wall: a service principal may run a catalogued mutation only when its ceiling is
            // Autonomous. None, Supervised, and any un-ceilinged catalogued mutation refuse-and-point (fail-closed), so
            // automation never reaches an ungoverned mutating route. The wall governs automation only; a human session
            // is unaffected (IsService false), still authorized by roles exactly as above.
            const service = AutomationPrincipal.IsService(session) && RouteCatalogue.Governs(route)
            if (service && this.modules.Automation === undefined && route.Ceiling !== AutomationCeiling.Autonomous)
            {
                this.RefuseAutomation(req, res, route)
                if (mutating)
                {
                    await this.Record(this.ActorOf(session), method, path, AppHost.StatusForbidden, undefined)
                }
                return
            }
            const bodyLimit = route.Definition.BodyLimit ?? this.config.DefaultBodyLimit
            const declared = JsonApi.DeclaredLength(req)
            if (declared !== undefined && declared > bodyLimit)
            {
                this.Refuse(req, res, AppHost.StatusTooLarge, BodyTooLargeError.DefaultMessage)
                return
            }
            let bufferedBody: Buffer | undefined
            let gateNote: string | undefined
            if (service && this.modules.Automation !== undefined)
            {
                // Over the limit ReadBytes throws BodyTooLargeError (caught below: 413), before any approval is created.
                bufferedBody = await JsonApi.ReadBytes(req, bodyLimit)
                const approvalId = AppHost.HeaderValue(req, AppHost.ApprovalHeader)
                const decision = await this.modules.Automation.Decide({ Route: route, Params: match.Params, Method: method, Path: path, Query: url.searchParams, Body: bufferedBody, Principal: AutomationPrincipal.IdOf(session!), ApprovalId: approvalId })
                if (decision.Kind !== GateDecisionKind.Run)
                {
                    await this.WriteDecision(res, decision, this.ActorOf(session), method, path, approvalId)
                    return
                }
                gateNote = decision.Note
                reserved = decision.Reserved
            }
            const context = new RequestContext(req, res, path, match.Params, url.searchParams, session, address, bodyLimit, bufferedBody)
            if (gateNote !== undefined)
            {
                context.NoteAudit(gateNote)
            }
            if (this.IsAudited(route, session))
            {
                audited = { Actor: this.ActorOf(session), Method: method, Path: path, Context: context }
            }
            await route.Definition.Handler(context)
            if (!res.headersSent)
            {
                res.writeHead(AppHost.StatusNoContent)
                res.end()
            }
        }
        catch (err)
        {
            if (!req.readableEnded)
            {
                JsonApi.Drain(req)
            }
            this.problems.Write(res, err)
        }
        finally
        {
            if (reserved !== undefined && this.modules.Automation !== undefined)
            {
                await this.modules.Automation.Settle(reserved, res.statusCode < AppHost.StatusBadRequest)
            }
            if (audited !== undefined)
            {
                await this.Record(audited.Actor, audited.Method, audited.Path, res.statusCode, audited.Context.AuditNote)
            }
        }
    }

    /** Whether the request's body is of the type the route accepts (JSON unless it declares a form body). */
    private static AcceptsBody(req: IncomingMessage, body: RouteBody): boolean
    {
        return body === RouteBody.Form ? JsonApi.IsForm(req) : JsonApi.IsJson(req)
    }

    /** A matched route is audited when it says so (mutations by default) and there is someone to name; a public route
     *  without a session is audited only when it asks explicitly. */
    private IsAudited(route: Route, session: SessionRecord | null): boolean
    {
        return route.Audited && (session !== null || route.Definition.Audited === true)
    }

    private Unrouted(req: IncomingMessage, res: ServerResponse, path: string, isApi: boolean, allowed: readonly HttpMethod[]): void
    {
        if (allowed.length > 0)
        {
            JsonApi.Drain(req)
            res.setHeader(AppHost.AllowHeader, allowed.join(AppHost.AllowSeparator))
            JsonApi.WriteJson(res, AppHost.StatusMethodNotAllowed, { [AppHost.ErrorField]: AppHost.MethodNotAllowedMessage })
            return
        }
        if (isApi || this.modules.Bundle === undefined)
        {
            this.Refuse(req, res, AppHost.StatusNotFound, AppHost.NotFoundMessage)
            return
        }
        JsonApi.Drain(req)
        this.modules.Bundle.Serve(req, res, path)
    }

    /** A refusal before authentication of a mutation: rate-limited per client address, then audited as anonymous. The
     *  hit is counted before the awaited audit write, so a parallel burst cannot slip past the gate. */
    private async RefuseAnonymous(req: IncomingMessage, res: ServerResponse, address: string, method: string, path: string, status: number, message: string): Promise<void>
    {
        const decision = await this.denials.Hit(address)
        if (!decision.Allowed)
        {
            this.WriteTooMany(req, res, decision.RetryAfterSeconds())
            return
        }
        this.Refuse(req, res, status, message)
        await this.Record(AuditEntry.AnonymousActor, method, path, status, undefined)
    }

    private Refuse(req: IncomingMessage, res: ServerResponse, status: number, message: string): void
    {
        JsonApi.Drain(req)
        JsonApi.WriteJson(res, status, { [AppHost.ErrorField]: message })
    }

    /** The automation-ceiling refusal: 403 naming the refused action and its ceiling, so the caller can point the
     *  owner to the console. The action/ceiling fields are the catalogue's own vocabulary; both may be undefined for a
     *  fail-closed refusal of an un-ceilinged mutation, where they drop from the JSON. */
    private RefuseAutomation(req: IncomingMessage, res: ServerResponse, route: Route): void
    {
        JsonApi.Drain(req)
        JsonApi.WriteJson(res, AppHost.StatusForbidden, { [AppHost.ErrorField]: AppHost.AutomationForbiddenError, [AppHost.AutomationActionField]: route.ActionId, [AppHost.AutomationCeilingField]: route.Ceiling })
    }

    /** Writes (and audits, inline: governed routes are mutations) a gate decision that is not a run. */
    private async WriteDecision(res: ServerResponse, decision: GateDecision, actor: string, method: string, path: string, approvalId: string | undefined): Promise<void>
    {
        if (decision.Kind === GateDecisionKind.Refuse)
        {
            JsonApi.WriteJson(res, AppHost.StatusForbidden, { [AppHost.ErrorField]: AppHost.AutomationForbiddenError, [AppHost.AutomationActionField]: decision.ActionId, [AppHost.AutomationCeilingField]: decision.Ceiling, [AppHost.ReasonField]: decision.Reason })
            await this.Record(actor, method, path, AppHost.StatusForbidden, undefined)
        }
        else if (decision.Kind === GateDecisionKind.Queued)
        {
            const approval = decision.Approval
            // An absent link drops from the JSON (no gate links: no link field).
            const link = this.modules.Automation?.LinkFor(approval)
            JsonApi.WriteJson(res, AppHost.StatusAccepted, { [AppHost.ApprovalField]: { [AppHost.IdField]: approval.Id, [AppHost.StatusField]: ApprovalStatus.Pending, [AppHost.AutomationActionField]: approval.ActionId, [AppHost.ExpiresAtField]: approval.ExpiresAt.toISOString(), [AppHost.LinkField]: link } })
            if (!decision.Existing)
            {
                this.NotifyQueued(approval)
            }
            await this.Record(actor, method, path, AppHost.StatusAccepted, AppHost.QueuedNote(approval.Id))
        }
        else if (decision.Kind === GateDecisionKind.Conflict)
        {
            JsonApi.WriteJson(res, AppHost.StatusConflict, { [AppHost.ErrorField]: AppHost.ApprovalConflictError, [AppHost.ReasonField]: decision.Reason })
            await this.Record(actor, method, path, AppHost.StatusConflict, AppHost.ConflictNote(approvalId, decision.Reason))
        }
    }

    /** Tells the gate's notifier about a new approval, fire-and-forget: scheduled after the 202 was written, never
     *  awaited by the response path (nor by Close), and a failure (thrown or rejected) is logged through Problems as
     *  an ApprovalNotifyError (the approval id, the failure's name and message), never failing the request. Bounded:
     *  at most the gate's NotifyLimit.MaxInFlight notifications run at once (a further one is dropped and logged), and
     *  one that has not settled after NotifyLimit.DeadlineMs is logged as timed out and frees its slot. */
    private NotifyQueued(approval: Approval): void
    {
        const gate = this.modules.Automation
        const notifier = gate?.Notifier
        if (gate === undefined || notifier === undefined)
        {
            return
        }
        const limit = gate.NotifyLimit
        if (this.notificationsInFlight >= limit.MaxInFlight)
        {
            this.NoteNotifyFailure(approval.Id, AppHost.NotifyDroppedReason + limit.MaxInFlight)
            return
        }
        this.notificationsInFlight++
        let open = true
        let timer: NodeJS.Timeout | undefined
        const settle = (failed: boolean, failure: unknown): void =>
        {
            if (!open)
            {
                return
            }
            open = false
            clearTimeout(timer)
            this.notificationsInFlight--
            if (failed)
            {
                this.NoteNotifyFailure(approval.Id, failure)
            }
        }
        timer = setTimeout(() => settle(true, AppHost.NotifyTimedOutReason + limit.DeadlineMs + AppHost.NotifyMillisecondsSuffix), limit.DeadlineMs)
        timer.unref()
        setImmediate(() =>
        {
            Promise.resolve()
                .then(() => notifier.Queued(gate.NoticeFor(approval)))
                .then(() => settle(false, undefined), (err: unknown) => settle(true, err))
        })
    }

    /** Logs a failed notification; a log sink that throws too is swallowed, so a notification can never crash the host. */
    private NoteNotifyFailure(approvalId: string, failure: unknown): void
    {
        try
        {
            this.problems.Log(ApprovalNotifyError.Of(approvalId, failure))
        }
        catch
        {
            // Nothing is left to tell: the request was answered long ago.
        }
    }

    private static QueuedNote(id: string): string
    {
        return AppHost.NoteApproval + id + AppHost.NoteQueued
    }

    private static ConflictNote(id: string | undefined, reason: string): string
    {
        return AppHost.NoteApproval + id + AppHost.NoteSeparator + reason
    }

    private static HeaderValue(req: IncomingMessage, name: string): string | undefined
    {
        const value = req.headers[name]
        return typeof value === 'string' ? value : undefined
    }

    private WriteTooMany(req: IncomingMessage, res: ServerResponse, retryAfterSeconds: number): void
    {
        res.setHeader(AppHost.RetryAfterHeader, String(retryAfterSeconds))
        this.Refuse(req, res, AppHost.StatusTooManyRequests, AppHost.TooManyRequestsMessage)
    }

    private async Record(actor: string, method: string, path: string, status: number, note: string | undefined): Promise<void>
    {
        await this.modules.Audit?.Record(actor, method, path, status, note)
    }

    private ActorOf(session: SessionRecord | null): string
    {
        return session === null ? AuditEntry.AnonymousActor : session.Claims.First(this.config.AuditActorClaim) ?? session.Subject
    }

    /** A WebSocket upgrade: a declared socket route, an allowed Host and Origin, and for a Session socket a single-use
     *  ticket (the lone subprotocol) naming a live session that the route's role admits; anything else destroys it. */
    private async Upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void>
    {
        // Node hands the upgrade's raw socket over without an error listener: a client reset while it is checked or
        // refused would otherwise be an uncaught error.
        socket.on(AppHost.ErrorEvent, () => socket.destroy())
        try
        {
            const url = AppHost.ParseTarget(req)
            const match = url === null ? undefined : this.modules.Routes.MatchSocket(url.pathname)
            if (match === undefined || !this.config.AllowedHosts.Allows(req) || !this.origins.Allows(req))
            {
                socket.destroy()
                return
            }
            const refusal = await match.Route.Definition.Admit?.(req) ?? null
            if (refusal !== null)
            {
                refusal.WriteTo(socket)
                return
            }
            const session = await this.SocketSession(match.Route, req)
            if (session === undefined)
            {
                socket.destroy()
                return
            }
            const context = new SocketContext(req, match.Params, session, this.addresses.Of(req))
            this.wss.handleUpgrade(req, socket, head, ws =>
            {
                this.sockets.add(ws)
                ws.on(AppHost.CloseEvent, () => this.sockets.delete(ws))
                match.Route.Definition.Handler(ws, context)
            })
        }
        catch
        {
            socket.destroy()
        }
    }

    /** The session a socket upgrade runs under (null for a public socket), or undefined when it is refused. */
    private async SocketSession(route: SocketRoute, req: IncomingMessage): Promise<SessionRecord | null | undefined>
    {
        if (route.Definition.Auth === RouteAuth.Public)
        {
            return null
        }
        const ticket = AppHost.SingleProtocol(req)
        const tickets = this.modules.Tickets
        const gate = this.modules.Sessions
        if (ticket === undefined || tickets === undefined || gate === undefined)
        {
            return undefined
        }
        const sessionId = await tickets.Redeem(ticket)
        const session = sessionId === null ? null : await gate.Sessions.ValidateId(sessionId)
        if (session === null)
        {
            return undefined
        }
        const outcome = this.authorizer.Authorize({ Method: HttpMethod.Get, Auth: route.Definition.Auth, Role: route.Definition.Role, AppRole: route.Definition.AppRole }, session)
        return outcome === AuthorizationOutcome.Allowed ? session : undefined
    }

    /** The request target against the own origin, or null when it does not parse (e.g. `//`). */
    private static ParseTarget(req: IncomingMessage): URL | null
    {
        try
        {
            return new URL(req.url ?? AppHost.RootPath, AppHost.BaseUrl)
        }
        catch
        {
            return null
        }
    }

    /** The lone Sec-WebSocket-Protocol value (the ticket), or undefined when absent, empty or multi-valued. */
    private static SingleProtocol(req: IncomingMessage): string | undefined
    {
        const raw = req.headers[AppHost.ProtocolHeader]
        if (typeof raw !== 'string')
        {
            return undefined
        }
        const value = raw.trim()
        return value.length === 0 || value.includes(AppHost.ProtocolSeparator) ? undefined : value
    }

    private static FirstProtocol(protocols: Set<string>): string | false
    {
        const first = protocols.values().next()
        return first.done === true ? false : first.value
    }
}
