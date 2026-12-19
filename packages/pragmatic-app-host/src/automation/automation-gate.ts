import type { Route } from '../routing/route-table.js'
import { JsonApi } from '../http/json-api.js'
import { AutomationCeiling, AutomationLevels } from './automation-ceiling.js'
import type { IAutomationPolicyRepository } from './automation-policy-repository.js'
import { ObjectTags } from './object-tag.js'
import type { IObjectTagSource, ObjectTag, ObjectTagGovernance } from './object-tag.js'
import { Approval, ApprovalIds, ApprovalPreview, ApprovalStatus, RequestDigest } from './approval.js'
import type { IApprovalRepository } from './approval-repository.js'
import { RouteCatalogue } from './route-catalogue.js'
import type { ActionProbe } from './action-variant.js'
import type { AutomationLinks } from './automation-links.js'
import { ApprovalNotice } from './approval-notifier.js'
import type { IApprovalNotifier } from './approval-notifier.js'

export enum GateDecisionKind
{
    Run = 'run',
    Refuse = 'refuse',
    Queued = 'queued',
    Conflict = 'conflict',
}

export enum GateRefuseReason
{
    Ceiling = 'ceiling',
    Setting = 'setting',
    Disabled = 'disabled',
}

export enum GateConflictReason
{
    NotFound = 'not_found',
    Principal = 'principal',
    Digest = 'digest',
    NotApproved = 'not_approved',
    Used = 'used',
    Expired = 'expired',
}

/** The buffered request, resolved against its route, as the gate sees it. */
export interface GateInput
{
    Route: Route
    Params: ReadonlyMap<string, string>
    Method: string
    Path: string
    Query: URLSearchParams
    Body: Buffer
    Principal: string
    ApprovalId: string | undefined
}

export interface RunDecision
{
    Kind: GateDecisionKind.Run
    ActionId: string
    Note: string | undefined
    /** The approval this run reserved, which the host must Settle (commit on success, release on failure) once the
     *  action finishes. Undefined for an Autonomous or approval-less run: nothing to settle. */
    Reserved: string | undefined
}

export interface RefuseDecision
{
    Kind: GateDecisionKind.Refuse
    ActionId: string | undefined
    Ceiling: AutomationCeiling | undefined
    Reason: GateRefuseReason
}

export interface QueuedDecision
{
    Kind: GateDecisionKind.Queued
    Approval: Approval
    Existing: boolean
}

export interface ConflictDecision
{
    Kind: GateDecisionKind.Conflict
    Reason: GateConflictReason
}

export type GateDecision = RunDecision | RefuseDecision | QueuedDecision | ConflictDecision

/** The gate's optional collaborators, one object so later additions never reorder positional arguments. */
export interface AutomationGateOptions
{
    /** The catalogue console kind (CatalogueConsole) the approvals are queued on, as a notice names it; required
     *  with a Notifier. */
    Console?: string
    /** Builds the per-approval console link carried in the 202 and in every approval view; absent: no link. */
    Links?: AutomationLinks
    /** Told (best effort, after the 202) when a new approval is queued; absent: nobody is told. */
    Notifier?: IApprovalNotifier
    /** Bounds on the notifications the host runs. Default: 16 at once, each given up (logged) after 120 s. */
    NotifyLimit?: NotifyLimit
    /** Resolves a target object's tags for a route that declares TagGovernance; absent: such a route fails closed to
     *  an untagged (Production) object, i.e. tags never raise autonomy. */
    TagSource?: IObjectTagSource
}

/** How many approval notifications the host runs at once, and how long it waits for one before logging it as timed
 *  out and freeing its slot. */
export interface NotifyLimit
{
    MaxInFlight: number
    DeadlineMs: number
}

/** The automation permission decision: effective level, the approval queue, and single-use ticket redemption. */
export class AutomationGate
{
    private static readonly Utf8 = 'utf8'
    private static readonly ApprovedByPrefix = 'approved by '
    private static readonly ApprovalInfix = ', approval '
    private static readonly NoConsoleMessage = 'AutomationGate: a Notifier needs the Console its notices name'
    private static readonly BadNotifyLimitMessage = 'AutomationGate: NotifyLimit needs a positive integer MaxInFlight and DeadlineMs'
    public static readonly DefaultNotifyLimit: Readonly<NotifyLimit> = Object.freeze({ MaxInFlight: 16, DeadlineMs: 120_000 })

    /** The console link builder the host's 202 and the endpoint's views share (one source); undefined: no link. */
    public readonly Links: AutomationLinks | undefined
    /** The approval-queued notifier the host calls (fire-and-forget) for each new approval; undefined: none. */
    public readonly Notifier: IApprovalNotifier | undefined
    /** The console kind the notices name; undefined without a notifier unless given. */
    public readonly Console: string | undefined
    /** The bounds the host applies to notifications. */
    public readonly NotifyLimit: Readonly<NotifyLimit>
    /** Resolves a tagged target object's tags; undefined when no source was wired (tag-governed routes then fail
     *  closed to Production). */
    public readonly TagSource: IObjectTagSource | undefined

    public constructor(
        public readonly Policies: IAutomationPolicyRepository,
        public readonly Approvals: IApprovalRepository,
        public readonly Clock: () => Date = () => new Date(),
        options: AutomationGateOptions = {},
    )
    {
        if (options.Notifier !== undefined && (options.Console === undefined || options.Console.trim().length === 0))
        {
            throw new Error(AutomationGate.NoConsoleMessage)
        }
        const limit = options.NotifyLimit ?? AutomationGate.DefaultNotifyLimit
        if (!Number.isInteger(limit.MaxInFlight) || limit.MaxInFlight < 1 || !Number.isInteger(limit.DeadlineMs) || limit.DeadlineMs < 1)
        {
            throw new Error(AutomationGate.BadNotifyLimitMessage)
        }
        this.Links = options.Links
        this.Notifier = options.Notifier
        this.Console = options.Console
        this.TagSource = options.TagSource
        this.NotifyLimit = Object.freeze({ MaxInFlight: limit.MaxInFlight, DeadlineMs: limit.DeadlineMs })
    }

    /** What the notifier is told about a new approval: ids, principal, dates, link and console; never the request. */
    public NoticeFor(approval: Approval): ApprovalNotice
    {
        if (this.Console === undefined)
        {
            throw new Error(AutomationGate.NoConsoleMessage)
        }
        return new ApprovalNotice(approval.Id, approval.ActionId, approval.Principal, approval.SubmittedAt, approval.ExpiresAt, this.LinkFor(approval), this.Console)
    }

    /** The console link of an approval, when the gate has links. */
    public LinkFor(approval: Approval): string | undefined
    {
        return this.Links?.For(approval.Id)
    }

    /** The effective level after folding the target object's tags for a tag‑governed route: the tag profile for the
     *  route's impact (ObjectTags.GrantFor), taken as a Min with the policy level so tags only ever lower autonomy
     *  below the code ceiling. A route without TagGovernance is returned unchanged. */
    private async LevelWithTags(input: GateInput, level: AutomationCeiling): Promise<AutomationCeiling>
    {
        const governance = input.Route.TagGovernance
        if (governance === undefined)
        {
            return level
        }
        const tags = await this.TagsFor(governance, input)
        return AutomationLevels.Min(level, ObjectTags.GrantFor(tags, governance.Impact))
    }

    /** The tags on the object the action targets, read from the request's path parameter through the tag source. An
     *  absent source, a missing parameter, or a source that throws yields no tags, so the object is treated as
     *  untagged (Production) and tag resolution fails closed to the supervised floor. */
    private async TagsFor(governance: ObjectTagGovernance, input: GateInput): Promise<readonly ObjectTag[]>
    {
        const id = input.Params.get(governance.Param)
        if (this.TagSource === undefined || id === undefined || id.length === 0)
        {
            return []
        }
        try
        {
            return await this.TagSource.TagsOf(governance.Kind, id)
        }
        catch
        {
            return []
        }
    }

    public async Decide(input: GateInput): Promise<GateDecision>
    {
        const resolved = RouteCatalogue.Resolve(input.Route, AutomationGate.Probe(input))
        if (resolved.ActionId === undefined || resolved.Ceiling === undefined)
        {
            return AutomationGate.Refuse(resolved.ActionId, resolved.Ceiling, GateRefuseReason.Ceiling)
        }
        const actionId = resolved.ActionId
        const now = this.Clock()
        const policy = await this.Policies.Load()
        const level = await this.LevelWithTags(input, policy.EffectiveLevel(actionId, resolved.Ceiling, input.Principal))

        if (level === AutomationCeiling.None)
        {
            let reason = GateRefuseReason.Setting
            if (resolved.Ceiling === AutomationCeiling.None)
            {
                reason = GateRefuseReason.Ceiling
            }
            else if (!policy.Enabled)
            {
                reason = GateRefuseReason.Disabled
            }
            return AutomationGate.Refuse(actionId, resolved.Ceiling, reason)
        }
        if (level === AutomationCeiling.Autonomous)
        {
            return { Kind: GateDecisionKind.Run, ActionId: actionId, Note: undefined, Reserved: undefined }
        }

        const digest = RequestDigest.Of(input.Method, input.Path, input.Query, input.Body)
        if (input.ApprovalId === undefined)
        {
            const existing = await this.Approvals.FindPending(input.Principal, digest, now)
            if (existing !== undefined)
            {
                return { Kind: GateDecisionKind.Queued, Approval: existing, Existing: true }
            }
            const approval = new Approval(
                ApprovalIds.New(), input.Principal, actionId, input.Method, input.Path, digest,
                ApprovalPreview.Of(input.Body, input.Route.Definition.Sensitive ?? []),
                now, new Date(now.getTime() + policy.PendingLifetimeMs), ApprovalStatus.Pending,
                undefined, undefined, undefined, undefined,
            )
            await this.Approvals.Create(approval, now)
            return { Kind: GateDecisionKind.Queued, Approval: approval, Existing: false }
        }

        return this.Redeem(input, input.ApprovalId, actionId, digest, now)
    }

    /** Redeems a presented approval against the request that bears it: it must exist, be this principal's, match the
     *  request digest, be Approved (not pending, in-flight, used or expired), and still win its single-use ticket. Any
     *  failure is a conflict; success reserves the ticket (Approved → InFlight) and runs the action once, carrying who
     *  approved it into the audit note. The host later settles the reserved ticket: Commit on success, Release on
     *  failure (so a failed action keeps its approval for a retry). */
    private async Redeem(input: GateInput, approvalId: string, actionId: string, digest: string, now: Date): Promise<GateDecision>
    {
        const approval = await this.Approvals.Get(approvalId)
        if (approval === undefined)
        {
            return AutomationGate.Conflict(GateConflictReason.NotFound)
        }
        if (approval.Principal !== input.Principal)
        {
            return AutomationGate.Conflict(GateConflictReason.Principal)
        }
        if (approval.Digest !== digest)
        {
            return AutomationGate.Conflict(GateConflictReason.Digest)
        }
        const status = approval.StatusAt(now)
        // A ticket already claimed (InFlight) by a concurrent attempt is spent from a redeemer's view: it conflicts
        // used, exactly as an already-Used ticket does.
        if (status === ApprovalStatus.Used || status === ApprovalStatus.InFlight)
        {
            return AutomationGate.Conflict(GateConflictReason.Used)
        }
        if (status === ApprovalStatus.Expired)
        {
            return AutomationGate.Conflict(GateConflictReason.Expired)
        }
        if (status !== ApprovalStatus.Approved)
        {
            return AutomationGate.Conflict(GateConflictReason.NotApproved)
        }
        if (!await this.Approvals.Reserve(approvalId, now))
        {
            return AutomationGate.Conflict(GateConflictReason.Used)
        }
        return {
            Kind: GateDecisionKind.Run,
            ActionId: actionId,
            Note: AutomationGate.ApprovedByPrefix + approval.ResolvedBy + AutomationGate.ApprovalInfix + approval.Id,
            Reserved: approval.Id,
        }
    }

    /** Settles a ticket the host reserved once its action has finished: Commit spends it (InFlight → Used) on success,
     *  Release returns it (InFlight → Approved) on failure so the same approval can be retried. Best effort: the
     *  conditional repository write is a no-op on a ticket that is no longer InFlight. */
    public async Settle(approvalId: string, committed: boolean): Promise<void>
    {
        if (committed)
        {
            await this.Approvals.Commit(approvalId)
        }
        else
        {
            await this.Approvals.Release(approvalId)
        }
    }

    /** A tolerant probe: a body that is not a plain JSON object (or does not parse) is simply absent. */
    private static Probe(input: GateInput): ActionProbe
    {
        let body: Record<string, unknown> | undefined
        try
        {
            const parsed = JsonApi.ParseJson(input.Body.toString(AutomationGate.Utf8))
            body = (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed as Record<string, unknown> : undefined
        }
        catch
        {
            body = undefined
        }
        return { Params: input.Params, Body: body }
    }

    private static Refuse(actionId: string | undefined, ceiling: AutomationCeiling | undefined, reason: GateRefuseReason): RefuseDecision
    {
        return { Kind: GateDecisionKind.Refuse, ActionId: actionId, Ceiling: ceiling, Reason: reason }
    }

    private static Conflict(reason: GateConflictReason): ConflictDecision
    {
        return { Kind: GateDecisionKind.Conflict, Reason: reason }
    }
}
