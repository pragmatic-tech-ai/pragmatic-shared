import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { Route } from '../../routing/route-table.js'
import { RouteAuth } from '../../routing/route.js'
import type { RouteDefinition } from '../../routing/route.js'
import { HttpMethod } from '../../http/http-method.js'
import { AutomationCeiling } from '../automation-ceiling.js'
import { AutomationPolicy } from '../automation-policy.js'
import { InMemoryAutomationPolicyRepository } from '../automation-policy-repository.js'
import { InMemoryApprovalRepository } from '../approval-repository.js'
import { ApprovalStatus } from '../approval.js'
import { AutomationGate, GateConflictReason, GateDecisionKind, GateRefuseReason } from '../automation-gate.js'
import type { GateDecision, GateInput } from '../automation-gate.js'
import { AutomationLinks } from '../automation-links.js'
import { ObjectImpact, ObjectKind, ObjectTag } from '../object-tag.js'
import type { IObjectTagSource } from '../object-tag.js'

class Fixture
{
    public static readonly Now = new Date('2026-12-05T12:00:00Z')
    public static readonly Fallback = 'platform.thing.change'
    public static readonly Variant = 'platform.thing.sup'
    public static readonly Auto = 'platform.thing.auto'
    public static readonly Sup = 'platform.thing.supervised'
    public static readonly Principal = 'agent-a'

    public clock = Fixture.Now
    public readonly Policies = new InMemoryAutomationPolicyRepository()
    public readonly Approvals = new InMemoryApprovalRepository()
    public readonly Gate = new AutomationGate(this.Policies, this.Approvals, () => this.clock)

    public static Route(extra: Partial<RouteDefinition>): Route
    {
        return new Route({ Method: HttpMethod.Post, Pattern: '/x', Auth: RouteAuth.Session, Handler: async () => undefined, ...extra })
    }

    public static Input(route: Route, body: string, principal: string = Fixture.Principal, approvalId: string | undefined = undefined): GateInput
    {
        return { Route: route, Params: new Map(), Method: 'POST', Path: '/x', Query: new URLSearchParams(), Body: Buffer.from(body), Principal: principal, ApprovalId: approvalId }
    }

    public static AutoRoute(): Route
    {
        return Fixture.Route({ ActionId: Fixture.Auto, Ceiling: AutomationCeiling.Autonomous })
    }

    public static SupRoute(): Route
    {
        return Fixture.Route({ ActionId: Fixture.Sup, Ceiling: AutomationCeiling.Supervised, Sensitive: ['secret'] })
    }

    public static VariantRoute(): Route
    {
        return Fixture.Route({
            ActionId: Fixture.Fallback,
            Ceiling: AutomationCeiling.None,
            Variants: [{ ActionId: Fixture.Variant, Ceiling: AutomationCeiling.Supervised, Applies: p => p.Body?.mode === 'sup' }],
        })
    }

    public async Queue(route: Route, body: string): Promise<string>
    {
        const d = await this.Gate.Decide(Fixture.Input(route, body))
        assert.equal(d.Kind, GateDecisionKind.Queued)
        return (d as { Approval: { Id: string } }).Approval.Id
    }

    public async Approve(id: string, ticketMs: number = 3_600_000): Promise<void>
    {
        const ok = await this.Approvals.Resolve(id, ApprovalStatus.Approved, 'op-1', undefined, new Date(this.clock.getTime() + ticketMs), this.clock)
        assert.equal(ok, true)
    }
}

/** A store whose ticket claim always fails — a race lost to another worker, or a replica that already spent the
 *  ticket. Every other operation behaves exactly as the in-memory store. */
class ReserveDeniedRepository extends InMemoryApprovalRepository
{
    public Reserve(): Promise<boolean>
    {
        return Promise.resolve(false)
    }
}

class Check
{
    public static Conflict(d: GateDecision, reason: GateConflictReason): void
    {
        assert.equal(d.Kind, GateDecisionKind.Conflict)
        assert.equal((d as { Reason: GateConflictReason }).Reason, reason)
    }

    public static Refuse(d: GateDecision, reason: GateRefuseReason, actionId: string | undefined): void
    {
        assert.equal(d.Kind, GateDecisionKind.Refuse)
        const r = d as { Reason: GateRefuseReason, ActionId: string | undefined }
        assert.equal(r.Reason, reason)
        assert.equal(r.ActionId, actionId)
    }
}

describe('AutomationGate', () =>
{
    test('Autonomous route runs with no note; an approval id is ignored and not consumed', async () =>
    {
        const f = new Fixture()
        const sup = Fixture.SupRoute()
        const id = await f.Queue(sup, '{"a":1}')
        await f.Approve(id)
        const d = await f.Gate.Decide(Fixture.Input(Fixture.AutoRoute(), '{"a":1}', Fixture.Principal, id))
        assert.deepEqual(d, { Kind: GateDecisionKind.Run, ActionId: Fixture.Auto, Note: undefined, Reserved: undefined })
        const row = await f.Approvals.Get(id)
        assert.equal(row?.StatusAt(f.clock), ApprovalStatus.Approved)
    })

    test('variant matching body queues under the variant id', async () =>
    {
        const f = new Fixture()
        const d = await f.Gate.Decide(Fixture.Input(Fixture.VariantRoute(), '{"mode":"sup"}'))
        assert.equal(d.Kind, GateDecisionKind.Queued)
        assert.equal((d as { Approval: { ActionId: string } }).Approval.ActionId, Fixture.Variant)
    })

    test('empty body refuses under the fallback id with ceiling', async () =>
    {
        const f = new Fixture()
        Check.Refuse(await f.Gate.Decide(Fixture.Input(Fixture.VariantRoute(), '')), GateRefuseReason.Ceiling, Fixture.Fallback)
    })

    test('malformed body refuses under the fallback id with ceiling, without throwing', async () =>
    {
        const f = new Fixture()
        Check.Refuse(await f.Gate.Decide(Fixture.Input(Fixture.VariantRoute(), '{nope')), GateRefuseReason.Ceiling, Fixture.Fallback)
    })

    for (const body of ['[]', 'null', '1', '"sup"'])
    {
        test('non-object body ' + body + ' is not a probe body: refuses ceiling under the fallback id', async () =>
        {
            const f = new Fixture()
            Check.Refuse(await f.Gate.Decide(Fixture.Input(Fixture.VariantRoute(), body)), GateRefuseReason.Ceiling, Fixture.Fallback)
        })
    }

    test('a * setting lowers an Autonomous action to Supervised, which queues', async () =>
    {
        const f = new Fixture()
        const base = AutomationPolicy.Default()
        await f.Policies.Save(new AutomationPolicy(true, [{ ActionId: Fixture.Auto, Principal: AutomationPolicy.StarPrincipal, Level: AutomationCeiling.Supervised }], base.TicketLifetimeMs, base.PendingLifetimeMs, undefined, undefined))
        const d = await f.Gate.Decide(Fixture.Input(Fixture.AutoRoute(), '{}'))
        assert.equal(d.Kind, GateDecisionKind.Queued)
    })

    test('an un-ceilinged route refuses with ceiling', async () =>
    {
        const f = new Fixture()
        Check.Refuse(await f.Gate.Decide(Fixture.Input(Fixture.Route({}), '{}')), GateRefuseReason.Ceiling, undefined)
    })

    test('a None-ceiling action refuses with ceiling', async () =>
    {
        const f = new Fixture()
        const route = Fixture.Route({ ActionId: Fixture.Fallback, Ceiling: AutomationCeiling.None })
        Check.Refuse(await f.Gate.Decide(Fixture.Input(route, '{}')), GateRefuseReason.Ceiling, Fixture.Fallback)
    })

    test('a setting of None refuses with setting', async () =>
    {
        const f = new Fixture()
        const base = AutomationPolicy.Default()
        await f.Policies.Save(new AutomationPolicy(true, [{ ActionId: Fixture.Auto, Principal: Fixture.Principal, Level: AutomationCeiling.None }], base.TicketLifetimeMs, base.PendingLifetimeMs, undefined, undefined))
        Check.Refuse(await f.Gate.Decide(Fixture.Input(Fixture.AutoRoute(), '{}')), GateRefuseReason.Setting, Fixture.Auto)
    })

    test('kill switch refuses disabled and leaves a valid approved ticket unconsumed', async () =>
    {
        const f = new Fixture()
        const sup = Fixture.SupRoute()
        const id = await f.Queue(sup, '{"a":1}')
        await f.Approve(id)
        const base = AutomationPolicy.Default()
        await f.Policies.Save(new AutomationPolicy(false, [], base.TicketLifetimeMs, base.PendingLifetimeMs, undefined, undefined))
        Check.Refuse(await f.Gate.Decide(Fixture.Input(sup, '{"a":1}', Fixture.Principal, id)), GateRefuseReason.Disabled, Fixture.Sup)
        const row = await f.Approvals.Get(id)
        assert.equal(row?.StatusAt(f.clock), ApprovalStatus.Approved)
    })

    test('supervised without id queues, then dedupes an identical request', async () =>
    {
        const f = new Fixture()
        const sup = Fixture.SupRoute()
        const first = await f.Gate.Decide(Fixture.Input(sup, '{"a":1,"secret":"x"}'))
        const second = await f.Gate.Decide(Fixture.Input(sup, '{"a":1,"secret":"x"}'))
        assert.equal(first.Kind, GateDecisionKind.Queued)
        assert.equal(second.Kind, GateDecisionKind.Queued)
        const a = first as { Approval: { Id: string, Preview: string, ExpiresAt: Date }, Existing: boolean }
        const b = second as { Approval: { Id: string }, Existing: boolean }
        assert.equal(a.Existing, false)
        assert.equal(b.Existing, true)
        assert.equal(b.Approval.Id, a.Approval.Id)
        assert.ok(!a.Approval.Preview.includes('"x"'))
        assert.equal(a.Approval.ExpiresAt.getTime(), Fixture.Now.getTime() + AutomationPolicy.Default().PendingLifetimeMs)
    })

    test('conflict not_found for an unknown id', async () =>
    {
        const f = new Fixture()
        Check.Conflict(await f.Gate.Decide(Fixture.Input(Fixture.SupRoute(), '{}', Fixture.Principal, 'nope')), GateConflictReason.NotFound)
    })

    test('conflict principal when the approval belongs to someone else', async () =>
    {
        const f = new Fixture()
        const sup = Fixture.SupRoute()
        const id = await f.Queue(sup, '{}')
        await f.Approve(id)
        Check.Conflict(await f.Gate.Decide(Fixture.Input(sup, '{}', 'agent-b', id)), GateConflictReason.Principal)
    })

    test('conflict digest when the body differs', async () =>
    {
        const f = new Fixture()
        const sup = Fixture.SupRoute()
        const id = await f.Queue(sup, '{"a":1}')
        await f.Approve(id)
        Check.Conflict(await f.Gate.Decide(Fixture.Input(sup, '{"a":2}', Fixture.Principal, id)), GateConflictReason.Digest)
    })

    test('redeem reserves the ticket (in-flight), and a second redeem conflicts used', async () =>
    {
        const f = new Fixture()
        const sup = Fixture.SupRoute()
        const id = await f.Queue(sup, '{}')
        await f.Approve(id)
        const first = await f.Gate.Decide(Fixture.Input(sup, '{}', Fixture.Principal, id))
        assert.deepEqual(first, { Kind: GateDecisionKind.Run, ActionId: Fixture.Sup, Note: 'approved by op-1, approval ' + id, Reserved: id })
        // The gate leaves the ticket InFlight; the host settles it afterwards (Commit/Release).
        assert.equal((await f.Approvals.Get(id))?.StatusAt(f.clock), ApprovalStatus.InFlight)
        Check.Conflict(await f.Gate.Decide(Fixture.Input(sup, '{}', Fixture.Principal, id)), GateConflictReason.Used)
    })

    test('Settle commits a reserved ticket on success and releases it (for a retry) on failure', async () =>
    {
        const f = new Fixture()
        const sup = Fixture.SupRoute()
        const id = await f.Queue(sup, '{}')
        await f.Approve(id)
        await f.Gate.Decide(Fixture.Input(sup, '{}', Fixture.Principal, id))
        await f.Gate.Settle(id, false)
        assert.equal((await f.Approvals.Get(id))?.StatusAt(f.clock), ApprovalStatus.Approved)
        // Released: the same approval redeems again, and this time it commits.
        const retry = await f.Gate.Decide(Fixture.Input(sup, '{}', Fixture.Principal, id))
        assert.equal(retry.Kind, GateDecisionKind.Run)
        await f.Gate.Settle(id, true)
        assert.equal((await f.Approvals.Get(id))?.StatusAt(f.clock), ApprovalStatus.Used)
    })

    test('conflict expired once the ticket is past expiry', async () =>
    {
        const f = new Fixture()
        const sup = Fixture.SupRoute()
        const id = await f.Queue(sup, '{}')
        await f.Approve(id, 60_000)
        f.clock = new Date(Fixture.Now.getTime() + 120_000)
        Check.Conflict(await f.Gate.Decide(Fixture.Input(sup, '{}', Fixture.Principal, id)), GateConflictReason.Expired)
    })

    test('conflict not_approved while still pending', async () =>
    {
        const f = new Fixture()
        const sup = Fixture.SupRoute()
        const id = await f.Queue(sup, '{}')
        Check.Conflict(await f.Gate.Decide(Fixture.Input(sup, '{}', Fixture.Principal, id)), GateConflictReason.NotApproved)
    })

    test('a lost Reserve on an approved, live ticket conflicts used — deterministically, no race', async () =>
    {
        const gate = new AutomationGate(new InMemoryAutomationPolicyRepository(), new ReserveDeniedRepository(), () => Fixture.Now)
        const sup = Fixture.SupRoute()
        const queued = await gate.Decide(Fixture.Input(sup, '{}'))
        const id = (queued as { Approval: { Id: string } }).Approval.Id
        assert.equal(await gate.Approvals.Resolve(id, ApprovalStatus.Approved, 'op-1', undefined, new Date(Fixture.Now.getTime() + 3_600_000), Fixture.Now), true)
        // Get returns an Approved approval whose ticket is live, so every pre-check passes; only Reserve fails. The
        // gate must map that to a used conflict and never run.
        Check.Conflict(await gate.Decide(Fixture.Input(sup, '{}', Fixture.Principal, id)), GateConflictReason.Used)
    })

    test('two concurrent redeems: exactly one runs, the other conflicts used', async () =>
    {
        const f = new Fixture()
        const sup = Fixture.SupRoute()
        const id = await f.Queue(sup, '{}')
        await f.Approve(id)
        const results = await Promise.all([
            f.Gate.Decide(Fixture.Input(sup, '{}', Fixture.Principal, id)),
            f.Gate.Decide(Fixture.Input(sup, '{}', Fixture.Principal, id)),
        ])
        assert.equal(results.filter(r => r.Kind === GateDecisionKind.Run).length, 1)
        const loser = results.find(r => r.Kind !== GateDecisionKind.Run)!
        Check.Conflict(loser, GateConflictReason.Used)
    })
    test('exposes the links it was given (one source for the host and the endpoint), none with the 0.38 positional shape', () =>
    {
        const links = new AutomationLinks('https://admin.example.com')
        const policies = new InMemoryAutomationPolicyRepository()
        const approvals = new InMemoryApprovalRepository()
        assert.equal(new AutomationGate(policies, approvals, () => Fixture.Now, { Links: links }).Links, links)
        assert.equal(new AutomationGate(policies, approvals).Links, undefined)
        assert.equal(new AutomationGate(policies, approvals, () => Fixture.Now).Links, undefined)
    })
})

/** The target-object-tag governance fold: a tag‑governed route's level is lowered by its target object's tag profile,
 *  clamped by the code ceiling, and fails closed to Production (supervised) when the object is untagged or unknown. */
class TagFixture
{
    public clock = Fixture.Now
    public readonly Policies = new InMemoryAutomationPolicyRepository()
    public readonly Approvals = new InMemoryApprovalRepository()
    public tags: ObjectTag[] = []
    public throwOnLookup = false
    private readonly source: IObjectTagSource = { TagsOf: async () => { if (this.throwOnLookup) { throw new Error('boom') } return this.tags } }
    public readonly Gate = new AutomationGate(this.Policies, this.Approvals, () => this.clock, { TagSource: this.source })
    public readonly GateNoSource = new AutomationGate(this.Policies, this.Approvals, () => this.clock)

    public static Governed(ceiling: AutomationCeiling, impact: ObjectImpact): Route
    {
        return Fixture.Route({ ActionId: 'platform.tenant.op', Ceiling: ceiling, TagGovernance: { Kind: ObjectKind.Tenant, Param: 'tenantId', Impact: impact } })
    }

    public static Input(route: Route): GateInput
    {
        return { Route: route, Params: new Map([['tenantId', 't-1']]), Method: 'POST', Path: '/x', Query: new URLSearchParams(), Body: Buffer.from('{}'), Principal: Fixture.Principal, ApprovalId: undefined }
    }
}

describe('AutomationGate: object-tag governance', () =>
{
    test('an untagged target fails closed to supervised, even on an autonomous-ceiling create route', async () =>
    {
        const f = new TagFixture()
        f.tags = []
        const d = await f.Gate.Decide(TagFixture.Input(TagFixture.Governed(AutomationCeiling.Autonomous, ObjectImpact.Create)))
        assert.equal(d.Kind, GateDecisionKind.Queued)
    })

    test('a temporary target runs an autonomous create with no approval', async () =>
    {
        const f = new TagFixture()
        f.tags = [ObjectTag.Temporary]
        const d = await f.Gate.Decide(TagFixture.Input(TagFixture.Governed(AutomationCeiling.Autonomous, ObjectImpact.Create)))
        assert.equal(d.Kind, GateDecisionKind.Run)
    })

    test('temporary frees create/mutate but not delete; teardown frees delete', async () =>
    {
        const f = new TagFixture()
        f.tags = [ObjectTag.Temporary]
        assert.equal((await f.Gate.Decide(TagFixture.Input(TagFixture.Governed(AutomationCeiling.Autonomous, ObjectImpact.Delete)))).Kind, GateDecisionKind.Queued)
        f.tags = [ObjectTag.Teardown]
        assert.equal((await f.Gate.Decide(TagFixture.Input(TagFixture.Governed(AutomationCeiling.Autonomous, ObjectImpact.Delete)))).Kind, GateDecisionKind.Run)
        f.tags = [ObjectTag.Temporary, ObjectTag.Teardown]
        assert.equal((await f.Gate.Decide(TagFixture.Input(TagFixture.Governed(AutomationCeiling.Autonomous, ObjectImpact.Delete)))).Kind, GateDecisionKind.Run)
    })

    test('no tag frees an irreversible action — the hard cap holds for temporary+teardown', async () =>
    {
        const f = new TagFixture()
        f.tags = [ObjectTag.Temporary, ObjectTag.Teardown]
        const d = await f.Gate.Decide(TagFixture.Input(TagFixture.Governed(AutomationCeiling.Autonomous, ObjectImpact.Irreversible)))
        assert.equal(d.Kind, GateDecisionKind.Queued)
    })

    test('production present dominates a test tag — stays supervised', async () =>
    {
        const f = new TagFixture()
        f.tags = [ObjectTag.Production, ObjectTag.Temporary]
        const d = await f.Gate.Decide(TagFixture.Input(TagFixture.Governed(AutomationCeiling.Autonomous, ObjectImpact.Create)))
        assert.equal(d.Kind, GateDecisionKind.Queued)
    })

    test('a tag cannot raise autonomy above the code ceiling', async () =>
    {
        const f = new TagFixture()
        f.tags = [ObjectTag.Temporary]
        const d = await f.Gate.Decide(TagFixture.Input(TagFixture.Governed(AutomationCeiling.Supervised, ObjectImpact.Create)))
        assert.equal(d.Kind, GateDecisionKind.Queued)
    })

    test('a source that throws fails closed to supervised', async () =>
    {
        const f = new TagFixture()
        f.tags = [ObjectTag.Temporary]
        f.throwOnLookup = true
        const d = await f.Gate.Decide(TagFixture.Input(TagFixture.Governed(AutomationCeiling.Autonomous, ObjectImpact.Create)))
        assert.equal(d.Kind, GateDecisionKind.Queued)
    })

    test('a governed route with no tag source wired fails closed to supervised', async () =>
    {
        const f = new TagFixture()
        const d = await f.GateNoSource.Decide(TagFixture.Input(TagFixture.Governed(AutomationCeiling.Autonomous, ObjectImpact.Create)))
        assert.equal(d.Kind, GateDecisionKind.Queued)
    })

    test('a route without TagGovernance is unaffected by tags (autonomous runs)', async () =>
    {
        const f = new TagFixture()
        f.tags = []
        const route = Fixture.Route({ ActionId: 'platform.tenant.op', Ceiling: AutomationCeiling.Autonomous })
        const d = await f.Gate.Decide(TagFixture.Input(route))
        assert.equal(d.Kind, GateDecisionKind.Run)
    })
})
