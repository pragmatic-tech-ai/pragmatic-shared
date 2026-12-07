import type { AutomationGate } from '../automation/automation-gate.js'
import { AutomationCeiling } from '../automation/automation-ceiling.js'
import { AutomationPolicy, AutomationPolicyRules } from '../automation/automation-policy.js'
import { ApprovalStatus } from '../automation/approval.js'
import type { Approval } from '../automation/approval.js'
import { AutomationPrincipal } from '../automation/automation-principal.js'
import { RouteCatalogue } from '../automation/route-catalogue.js'
import { AuthorizationOutcome, ClaimsAuthorizer } from '../authz/claims-authorizer.js'
import { HttpMethod } from '../http/http-method.js'
import type { RouteTable } from '../routing/route-table.js'
import { RouteAuth } from '../routing/route.js'
import type { RequestContext } from '../routing/request-context.js'
import type { SessionRecord } from '../session/session-record.js'

/** The console whose action ids the endpoint's own mutations carry (`<console>.automation.<verb>`). */
export enum CatalogueConsole
{
    Platform = 'platform',
    Tenant = 'tenant',
    Ledger = 'ledger',
}

export interface AutomationEndpointOptions
{
    Console: CatalogueConsole
    /** Who may read the policy and resolve approvals: a tenant role and/or this application's role. */
    Resolver: { Role?: string | readonly string[], AppRole?: string | readonly string[] }
}

/**
 * The automation surface of a console: the action catalogue with each caller's effective level, the runtime policy
 * (kill switch and settings), and the approval queue. The mutations (policy-set, approval-approve, approval-refuse)
 * are catalogued with the None ceiling, so the gate keeps every service principal out of them; the handlers only ever
 * run for a human holding the Resolver role. State is the gate's own (one home).
 */
export class AutomationEndpoint
{
    private static readonly DefaultPrefix = '/api/automation'
    private static readonly ActionsPath = '/actions'
    private static readonly PolicyPath = '/policy'
    private static readonly ApprovalsPath = '/approvals'
    private static readonly ApprovalPath = '/approvals/:id'
    private static readonly ApprovePath = '/approvals/:id/approve'
    private static readonly RefusePath = '/approvals/:id/refuse'
    private static readonly IdParam = 'id'
    private static readonly StatusQuery = 'status'
    private static readonly ActionIdInfix = '.automation.'
    private static readonly PolicySetVerb = 'policy-set'
    private static readonly ApproveVerb = 'approval-approve'
    private static readonly RefuseVerb = 'approval-refuse'
    private static readonly StatusOk = 200
    private static readonly StatusBadRequest = 400
    private static readonly StatusForbidden = 403
    private static readonly StatusNotFound = 404
    private static readonly StatusConflict = 409
    private static readonly ListLimit = 200
    private static readonly ReasonMin = 1
    private static readonly ReasonMax = 500
    private static readonly ReasonField = 'reason'
    private static readonly ErrorField = 'error'
    private static readonly ProblemsField = 'problems'
    private static readonly ActionsField = 'actions'
    private static readonly ApprovalsField = 'approvals'
    private static readonly ActionField = 'action'
    private static readonly MethodField = 'method'
    private static readonly PatternField = 'pattern'
    private static readonly CeilingField = 'ceiling'
    private static readonly LevelField = 'level'
    private static readonly InvalidPolicyError = 'invalid_policy'
    private static readonly InvalidReasonError = 'invalid_reason'
    private static readonly NotPendingError = 'approval_not_pending'
    private static readonly NotFoundError = 'not_found'
    private static readonly ForbiddenError = 'forbidden'
    private static readonly PolicyNotePrefix = 'policy: enabled '
    private static readonly PolicyNoteArrow = '->'
    private static readonly PolicyNoteSettings = ', settings '
    private static readonly ApprovalNotePrefix = 'approval '
    private static readonly ApprovedNoteSuffix = ' approved'
    private static readonly RefusedNoteSuffix = ' refused'
    private static readonly ConsoleMismatchMessage = 'AutomationEndpoint: the gate notices name console '
    private static readonly ConsoleMismatchInfix = ', the endpoint serves console '

    private readonly resolverAuthorizer = new ClaimsAuthorizer()

    public constructor(public readonly Gate: AutomationGate, private readonly options: AutomationEndpointOptions)
    {
        // The gate's notices name the console (AutomationGateOptions.Console): it must be this endpoint's, or a mail
        // would point the owner at the wrong console.
        if (Gate.Console !== undefined && Gate.Console !== options.Console)
        {
            throw new Error(AutomationEndpoint.ConsoleMismatchMessage + Gate.Console + AutomationEndpoint.ConsoleMismatchInfix + options.Console)
        }
    }

    public Register(table: RouteTable, prefix: string = AutomationEndpoint.DefaultPrefix): void
    {
        const K = AutomationEndpoint
        const resolver = this.options.Resolver
        const id = (verb: string): string => this.options.Console + K.ActionIdInfix + verb
        table
            .Add({ Method: HttpMethod.Get, Pattern: prefix + K.ActionsPath, Auth: RouteAuth.Session, Role: ClaimsAuthorizer.AnySignedIn, Handler: ctx => this.Actions(ctx, table) })
            .Add({ Method: HttpMethod.Get, Pattern: prefix + K.PolicyPath, Auth: RouteAuth.Session, Role: resolver.Role, AppRole: resolver.AppRole, Handler: ctx => this.GetPolicy(ctx) })
            .Add({ Method: HttpMethod.Put, Pattern: prefix + K.PolicyPath, Auth: RouteAuth.Session, Role: resolver.Role, AppRole: resolver.AppRole, ActionId: id(K.PolicySetVerb), Ceiling: AutomationCeiling.None, Handler: ctx => this.PutPolicy(ctx, table) })
            .Add({ Method: HttpMethod.Get, Pattern: prefix + K.ApprovalsPath, Auth: RouteAuth.Session, Role: ClaimsAuthorizer.AnySignedIn, Handler: ctx => this.ListApprovals(ctx) })
            .Add({ Method: HttpMethod.Get, Pattern: prefix + K.ApprovalPath, Auth: RouteAuth.Session, Role: ClaimsAuthorizer.AnySignedIn, Handler: ctx => this.GetApproval(ctx) })
            .Add({ Method: HttpMethod.Post, Pattern: prefix + K.ApprovePath, Auth: RouteAuth.Session, Role: resolver.Role, AppRole: resolver.AppRole, ActionId: id(K.ApproveVerb), Ceiling: AutomationCeiling.None, Handler: ctx => this.Approve(ctx) })
            .Add({ Method: HttpMethod.Post, Pattern: prefix + K.RefusePath, Auth: RouteAuth.Session, Role: resolver.Role, AppRole: resolver.AppRole, ActionId: id(K.RefuseVerb), Ceiling: AutomationCeiling.None, Handler: ctx => this.Refuse(ctx) })
    }

    /** The status named by exactly one of the enum's values; anything else (or absent) is undefined. */
    private static ParseStatus(raw: string | null): ApprovalStatus | undefined
    {
        return Object.values(ApprovalStatus).find(status => status === raw)
    }

    /** The human resolving: the session's subject (becomes the approval's ResolvedBy). */
    private ActorOf(ctx: RequestContext): string
    {
        return ctx.RequireSession().Subject
    }

    private async Actions(ctx: RequestContext, table: RouteTable): Promise<void>
    {
        const K = AutomationEndpoint
        const entries = RouteCatalogue.Of(table.All())
        const policy = await this.Gate.Policies.Load()
        const principalKey = AutomationPrincipal.IsService(ctx.Session) ? AutomationPrincipal.IdOf(ctx.RequireSession()) : ClaimsAuthorizer.AnySignedIn
        ctx.WriteJson(K.StatusOk, {
            [K.ActionsField]: entries.map(e => ({
                [K.ActionField]: e.ActionId,
                [K.MethodField]: e.Method,
                [K.PatternField]: e.Pattern,
                [K.CeilingField]: e.Ceiling,
                [K.LevelField]: policy.EffectiveLevel(e.ActionId, e.Ceiling, principalKey),
            })),
        })
    }

    private async GetPolicy(ctx: RequestContext): Promise<void>
    {
        ctx.WriteJson(AutomationEndpoint.StatusOk, (await this.Gate.Policies.Load()).ToJson())
    }

    private async PutPolicy(ctx: RequestContext, table: RouteTable): Promise<void>
    {
        const K = AutomationEndpoint
        const before = await this.Gate.Policies.Load()
        const now = this.Gate.Clock()
        const actor = this.ActorOf(ctx)
        const raw = await ctx.ReadJson()
        let parsed: AutomationPolicy
        try
        {
            parsed = AutomationPolicy.FromJson(raw)
        }
        catch (err)
        {
            ctx.WriteJson(K.StatusBadRequest, { [K.ErrorField]: K.InvalidPolicyError, [K.ProblemsField]: [String((err as Error).message)] })
            return
        }
        const policy = new AutomationPolicy(parsed.Enabled, parsed.Settings, parsed.TicketLifetimeMs, parsed.PendingLifetimeMs, actor, now)
        const problems = AutomationPolicyRules.Validate(policy, RouteCatalogue.Of(table.All()))
        if (problems.length > 0)
        {
            ctx.WriteJson(K.StatusBadRequest, { [K.ErrorField]: K.InvalidPolicyError, [K.ProblemsField]: problems })
            return
        }
        await this.Gate.Policies.Save(policy)
        ctx.NoteAudit(K.PolicyNotePrefix + before.Enabled + K.PolicyNoteArrow + policy.Enabled + K.PolicyNoteSettings + before.Settings.length + K.PolicyNoteArrow + policy.Settings.length)
        ctx.WriteJson(K.StatusOk, policy.ToJson())
    }

    /** A service principal sees only the approvals it submitted; a human needs the Resolver role and sees all. */
    private async ListApprovals(ctx: RequestContext): Promise<void>
    {
        const K = AutomationEndpoint
        const session = ctx.RequireSession()
        let principal: string | undefined
        if (AutomationPrincipal.IsService(session))
        {
            principal = AutomationPrincipal.IdOf(session)
        }
        else if (!this.IsResolver(session))
        {
            ctx.WriteJson(K.StatusForbidden, { [K.ErrorField]: K.ForbiddenError })
            return
        }
        const status = K.ParseStatus(ctx.Query.get(K.StatusQuery))
        const now = this.Gate.Clock()
        const list = await this.Gate.Approvals.List(status, now, K.ListLimit, principal)
        ctx.WriteJson(K.StatusOk, { [K.ApprovalsField]: list.map(a => this.View(a, now)) })
    }

    /** The approval's view with its console link (when the gate has links). */
    private View(approval: Approval, now: Date): Record<string, unknown>
    {
        return approval.ToView(now, this.Gate.LinkFor(approval))
    }

    private async GetApproval(ctx: RequestContext): Promise<void>
    {
        const K = AutomationEndpoint
        const session = ctx.RequireSession()
        const now = this.Gate.Clock()
        const approval = await this.Gate.Approvals.Get(ctx.Param(K.IdParam))
        if (AutomationPrincipal.IsService(session))
        {
            if (approval === undefined || approval.Principal !== AutomationPrincipal.IdOf(session))
            {
                ctx.WriteJson(K.StatusNotFound, { [K.ErrorField]: K.NotFoundError })
                return
            }
            ctx.WriteJson(K.StatusOk, this.View(approval, now))
            return
        }
        if (!this.IsResolver(session))
        {
            ctx.WriteJson(K.StatusForbidden, { [K.ErrorField]: K.ForbiddenError })
            return
        }
        if (approval === undefined)
        {
            ctx.WriteJson(K.StatusNotFound, { [K.ErrorField]: K.NotFoundError })
            return
        }
        ctx.WriteJson(K.StatusOk, this.View(approval, now))
    }

    // Reuses the same options.Resolver roles the registered Resolver routes use, so this in-handler human check matches route-level authorization.
    private IsResolver(session: SessionRecord): boolean
    {
        const resolver = this.options.Resolver
        const route = { Method: HttpMethod.Get, Auth: RouteAuth.Session, Role: resolver.Role, AppRole: resolver.AppRole }
        return this.resolverAuthorizer.Authorize(route, session) === AuthorizationOutcome.Allowed
    }

    private async Approve(ctx: RequestContext): Promise<void>
    {
        const K = AutomationEndpoint
        const id = ctx.Param(K.IdParam)
        const now = this.Gate.Clock()
        const policy = await this.Gate.Policies.Load()
        const ticketExpiresAt = new Date(now.getTime() + policy.TicketLifetimeMs)
        const ok = await this.Gate.Approvals.Resolve(id, ApprovalStatus.Approved, this.ActorOf(ctx), undefined, ticketExpiresAt, now)
        if (!ok)
        {
            ctx.WriteJson(K.StatusConflict, { [K.ErrorField]: K.NotPendingError })
            return
        }
        ctx.NoteAudit(K.ApprovalNotePrefix + id + K.ApprovedNoteSuffix)
        const resolved = await this.Gate.Approvals.Get(id)
        if (resolved === undefined)
        {
            ctx.WriteJson(K.StatusNotFound, { [K.ErrorField]: K.NotFoundError })
            return
        }
        ctx.WriteJson(K.StatusOk, this.View(resolved, now))
    }

    private async Refuse(ctx: RequestContext): Promise<void>
    {
        const K = AutomationEndpoint
        const id = ctx.Param(K.IdParam)
        const body = await ctx.ReadJsonObject()
        const reason = body[K.ReasonField]
        if (typeof reason !== 'string' || reason.length < K.ReasonMin || reason.length > K.ReasonMax)
        {
            ctx.WriteJson(K.StatusBadRequest, { [K.ErrorField]: K.InvalidReasonError })
            return
        }
        const now = this.Gate.Clock()
        const ok = await this.Gate.Approvals.Resolve(id, ApprovalStatus.Refused, this.ActorOf(ctx), reason, undefined, now)
        if (!ok)
        {
            ctx.WriteJson(K.StatusConflict, { [K.ErrorField]: K.NotPendingError })
            return
        }
        ctx.NoteAudit(K.ApprovalNotePrefix + id + K.RefusedNoteSuffix)
        const resolved = await this.Gate.Approvals.Get(id)
        if (resolved === undefined)
        {
            ctx.WriteJson(K.StatusNotFound, { [K.ErrorField]: K.NotFoundError })
            return
        }
        ctx.WriteJson(K.StatusOk, this.View(resolved, now))
    }
}
