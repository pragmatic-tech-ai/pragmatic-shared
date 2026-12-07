import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { HostFixture } from '../../tests/support/host-fixture.js'
import { HttpMethod } from '../../http/http-method.js'
import { RouteAuth } from '../../routing/route.js'
import { AutomationCeiling } from '../../automation/automation-ceiling.js'
import { AutomationGate } from '../../automation/automation-gate.js'
import { AutomationPolicy } from '../../automation/automation-policy.js'
import { InMemoryAutomationPolicyRepository } from '../../automation/automation-policy-repository.js'
import { InMemoryApprovalRepository } from '../../automation/approval-repository.js'
import { RouteCatalogue } from '../../automation/route-catalogue.js'
import { AutomationEndpoint, CatalogueConsole } from '../automation-endpoint.js'
import { AutomationLinks } from '../../automation/automation-links.js'
import { Approval, ApprovalStatus } from '../../automation/approval.js'
import { SqlApprovalRepository } from '../../automation/sql-approval-repository.js'
import { SqlTestSessions } from '@pragmatic-tech-ai/pragmatic-realm-adapters/testing'

class Routes
{
    public static readonly Auto = 'platform.sample.auto'
    public static readonly Sup = 'platform.sample.sup'

    public static Declare(fixture: HostFixture, calls: string[]): void
    {
        fixture.Routes
            .Add({ Method: HttpMethod.Post, Pattern: '/api/auto', Auth: RouteAuth.Session, Role: 'ops', ActionId: Routes.Auto, Ceiling: AutomationCeiling.Autonomous, Handler: async ctx =>
            {
                calls.push('auto')
                ctx.WriteJson(200, { ran: true })
            } })
            .Add({ Method: HttpMethod.Post, Pattern: '/api/sup', Auth: RouteAuth.Session, Role: 'ops', ActionId: Routes.Sup, Ceiling: AutomationCeiling.Supervised, Handler: async ctx =>
            {
                calls.push('sup')
                ctx.WriteJson(200, { echoed: await ctx.ReadJsonObject() })
            } })
    }

    public static Policy(overrides: Record<string, unknown>): Record<string, unknown>
    {
        return { ...AutomationPolicy.Default().ToJson(), ...overrides }
    }
}

describe('AutomationEndpoint', () =>
{
    let fixture: HostFixture
    let calls: string[]
    let gate: AutomationGate
    let serviceCookie: string
    let otherCookie: string
    let adminCookie: string
    let opsCookie: string

    const clock = (): Date => new Date()

    beforeEach(async () =>
    {
        fixture = new HostFixture()
        calls = []
        Routes.Declare(fixture, calls)
        gate = new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository(), clock)
        new AutomationEndpoint(gate, { Console: CatalogueConsole.Platform, Resolver: { Role: 'automation-admin' } }).Register(fixture.Routes)
        await fixture.Start({ AllowedHosts: ['console.example'] }, { Automation: gate })
        serviceCookie = await fixture.SignIn('agent:coordinator', ['ops'], { pragmatic_principal: 'service' })
        otherCookie = await fixture.SignIn('agent:other', ['ops'], { pragmatic_principal: 'service' })
        adminCookie = await fixture.SignIn('admin@x', ['automation-admin'])
        opsCookie = await fixture.SignIn('ops@x', ['ops'])
    })

    afterEach(async () => await fixture.Stop())

    it('refuses a gate whose notice console is not the endpoint console', () =>
    {
        const tenantGate = new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository(), clock, { Console: CatalogueConsole.Tenant })
        assert.throws(() => new AutomationEndpoint(tenantGate, { Console: CatalogueConsole.Platform, Resolver: { Role: 'automation-admin' } }), /console/)
        assert.doesNotThrow(() => new AutomationEndpoint(tenantGate, { Console: CatalogueConsole.Tenant, Resolver: { Role: 'automation-admin' } }))
    })

    it('keeps the catalogue complete with the endpoint registered', () =>
    {
        assert.doesNotThrow(() => RouteCatalogue.AssertComplete(fixture.Routes.All()))
    })

    it('refuses a service principal on policy-set, approve and refuse', async () =>
    {
        const serviceAdmin = await fixture.SignIn('agent:rogue', ['automation-admin'], { pragmatic_principal: 'service' })
        const put = await fixture.Send('/api/automation/policy', { Method: 'PUT', Cookie: serviceAdmin, Json: Routes.Policy({}) })
        const approve = await fixture.Send('/api/automation/approvals/x/approve', { Method: 'POST', Cookie: serviceAdmin, Json: {} })
        const refuse = await fixture.Send('/api/automation/approvals/x/refuse', { Method: 'POST', Cookie: serviceAdmin, Json: { reason: 'no' } })
        for (const answer of [put, approve, refuse])
        {
            assert.equal(answer.Status, 403)
            assert.equal(answer.Json().error, 'automation_forbidden')
        }
    })

    it('rejects a setting above the ceiling with 400 naming the action', async () =>
    {
        const settings = [{ action: Routes.Sup, principal: '*', level: 'autonomous' }]
        const answer = await fixture.Send('/api/automation/policy', { Method: 'PUT', Cookie: adminCookie, Json: Routes.Policy({ settings }) })
        assert.equal(answer.Status, 400)
        assert.equal(answer.Json().error, 'invalid_policy')
        assert.ok((answer.Json().problems as string[]).some(p => p.includes(Routes.Sup)))
    })

    it('refuses a non-resolver human on the policy', async () =>
    {
        const answer = await fixture.Send('/api/automation/policy', { Cookie: opsCookie })
        assert.equal(answer.Status, 403)
    })

    it('the kill switch disables an Autonomous route for the service principal', async () =>
    {
        const put = await fixture.Send('/api/automation/policy', { Method: 'PUT', Cookie: adminCookie, Json: Routes.Policy({ enabled: false }) })
        assert.equal(put.Status, 200)
        assert.equal(put.Json().updatedBy, 'admin@x')
        const answer = await fixture.Send('/api/auto', { Method: 'POST', Cookie: serviceCookie, Json: {} })
        assert.equal(answer.Status, 403)
        assert.equal(answer.Json().reason, 'disabled')
        assert.deepEqual(calls, [])
        const audit = (await fixture.AuditRepository.Recent(2))[1]
        assert.equal(audit?.Note, 'policy: enabled true->false, settings 0->0')
    })

    it('GET /actions shows a level lowered by a * setting', async () =>
    {
        const settings = [{ action: Routes.Auto, principal: '*', level: 'supervised' }]
        assert.equal((await fixture.Send('/api/automation/policy', { Method: 'PUT', Cookie: adminCookie, Json: Routes.Policy({ settings }) })).Status, 200)
        const answer = await fixture.Send('/api/automation/actions', { Cookie: opsCookie })
        assert.equal(answer.Status, 200)
        const actions = answer.Json().actions as { action: string, level: string, ceiling: string }[]
        const auto = actions.find(a => a.action === Routes.Auto)
        assert.equal(auto?.ceiling, 'autonomous')
        assert.equal(auto?.level, 'supervised')
        assert.equal(actions.find(a => a.action === Routes.Sup)?.level, 'supervised')
        assert.equal(actions.find(a => a.action === 'platform.automation.policy-set')?.level, 'none')
    })

    it('hides another principal\'s approval (404), shows the owner theirs, and gates humans on the resolver role', async () =>
    {
        const queued = await fixture.Send('/api/sup', { Method: 'POST', Cookie: otherCookie, Json: { a: 1 } })
        assert.equal(queued.Status, 202)
        const id = (queued.Json().approval as { id: string }).id
        assert.equal((await fixture.Send('/api/automation/approvals/' + id, { Cookie: serviceCookie })).Status, 404)
        assert.equal((await fixture.Send('/api/automation/approvals/' + id, { Cookie: otherCookie })).Status, 200)
        assert.equal((await fixture.Send('/api/automation/approvals/' + id, { Cookie: opsCookie })).Status, 403)
        assert.equal((await fixture.Send('/api/automation/approvals/' + id, { Cookie: adminCookie })).Status, 200)
        assert.equal((await fixture.Send('/api/automation/approvals/nope', { Cookie: adminCookie })).Status, 404)
    })

    it('lists approvals for the resolver', async () =>
    {
        await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { a: 1 } })
        const answer = await fixture.Send('/api/automation/approvals?status=pending', { Cookie: adminCookie })
        assert.equal(answer.Status, 200)
        assert.equal((answer.Json().approvals as unknown[]).length, 1)
    })

    it('answers 409 when approving twice', async () =>
    {
        const queued = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { a: 1 } })
        const id = (queued.Json().approval as { id: string }).id
        assert.equal((await fixture.Send('/api/automation/approvals/' + id + '/approve', { Method: 'POST', Cookie: adminCookie, Json: {} })).Status, 200)
        const second = await fixture.Send('/api/automation/approvals/' + id + '/approve', { Method: 'POST', Cookie: adminCookie, Json: {} })
        assert.equal(second.Status, 409)
        assert.deepEqual(second.Json(), { error: 'approval_not_pending' })
    })

    it('answers 400 for a refusal with an empty reason, and refuses with a reason', async () =>
    {
        const queued = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { a: 1 } })
        const id = (queued.Json().approval as { id: string }).id
        const empty = await fixture.Send('/api/automation/approvals/' + id + '/refuse', { Method: 'POST', Cookie: adminCookie, Json: { reason: '' } })
        assert.equal(empty.Status, 400)
        const ok = await fixture.Send('/api/automation/approvals/' + id + '/refuse', { Method: 'POST', Cookie: adminCookie, Json: { reason: 'not today' } })
        assert.equal(ok.Status, 200)
        assert.equal(ok.Json().status, 'refused')
    })

    it('refuses a role-less service session with a generic 403 and changes no state', async () =>
    {
        const plain = await fixture.SignIn('agent:plain', ['ops'], { pragmatic_principal: 'service' })
        const answer = await fixture.Send('/api/automation/policy', { Method: 'PUT', Cookie: plain, Json: Routes.Policy({ enabled: false }) })
        assert.equal(answer.Status, 403)
        assert.notEqual(answer.Json().error, 'automation_forbidden')
        const stored = await gate.Policies.Load()
        assert.equal(stored.Enabled, true)
        assert.equal(stored.Settings.length, 0)
    })

    it('shows a service principal its own per-principal level on GET /actions', async () =>
    {
        const settings = [{ action: Routes.Auto, principal: 'coordinator', level: 'supervised' }]
        assert.equal((await fixture.Send('/api/automation/policy', { Method: 'PUT', Cookie: adminCookie, Json: Routes.Policy({ settings }) })).Status, 200)
        const asService = (await fixture.Send('/api/automation/actions', { Cookie: serviceCookie })).Json().actions as { action: string, level: string }[]
        assert.equal(asService.find(a => a.action === Routes.Auto)?.level, 'supervised')
        const asHuman = (await fixture.Send('/api/automation/actions', { Cookie: opsCookie })).Json().actions as { action: string, level: string }[]
        assert.equal(asHuman.find(a => a.action === Routes.Auto)?.level, 'autonomous')
    })

    it('notes the resolution of an approval exactly in the audit', async () =>
    {
        const first = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { a: 1 } })
        const approveId = (first.Json().approval as { id: string }).id
        await fixture.Send('/api/automation/approvals/' + approveId + '/approve', { Method: 'POST', Cookie: adminCookie, Json: {} })
        assert.equal((await fixture.AuditRepository.Recent(1))[0]?.Note, 'approval ' + approveId + ' approved')
        const second = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { a: 2 } })
        const refuseId = (second.Json().approval as { id: string }).id
        await fixture.Send('/api/automation/approvals/' + refuseId + '/refuse', { Method: 'POST', Cookie: adminCookie, Json: { reason: 'no' } })
        assert.equal((await fixture.AuditRepository.Recent(1))[0]?.Note, 'approval ' + refuseId + ' refused')
    })

    it('runs the full flow over HTTP: queue, approve, redeem, audited by the right actors', async () =>
    {
        const queued = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { x: 1 } })
        assert.equal(queued.Status, 202)
        const id = (queued.Json().approval as { id: string }).id
        const approved = await fixture.Send('/api/automation/approvals/' + id + '/approve', { Method: 'POST', Cookie: adminCookie, Json: {} })
        assert.equal(approved.Status, 200)
        assert.equal(approved.Json().status, 'approved')
        const ran = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { x: 1 }, Headers: { 'pragmatic-approval': id } })
        assert.equal(ran.Status, 200)
        assert.deepEqual(calls, ['sup'])
        const audit = [...(await fixture.AuditRepository.Recent(3))].reverse()
        assert.deepEqual(audit.map(a => a.Actor), ['agent:coordinator', 'admin@x', 'agent:coordinator'])
        assert.ok(String(audit[2]?.Note).includes('approved by admin@x'))
    })
})

class OwnList
{
    public static readonly Base = 'https://admin.example.com'

    /** An approval stored straight into the repository (a human-submitted one cannot come through the gate). */
    public static Stored(id: string, principal: string, submittedAt: Date): Approval
    {
        return new Approval(id, principal, Routes.Sup, 'POST', '/api/sup', 'digest-' + id, '{}', submittedAt, new Date(submittedAt.getTime() + 3_600_000), ApprovalStatus.Pending, undefined, undefined, undefined, undefined)
    }
}

SqlTestSessions.Describe('AutomationEndpoint own-approvals list and link', (makeSession, backend) =>
{
    describe(backend, () =>
    {
        let fixture: HostFixture
        let gate: AutomationGate
        let serviceCookie: string
        let otherCookie: string
        let adminCookie: string
        let opsCookie: string

        beforeEach(async () =>
        {
            fixture = new HostFixture()
            Routes.Declare(fixture, [])
            gate = new AutomationGate(new InMemoryAutomationPolicyRepository(), await SqlApprovalRepository.Open(await makeSession()), () => new Date(), { Links: new AutomationLinks(OwnList.Base) })
            new AutomationEndpoint(gate, { Console: CatalogueConsole.Platform, Resolver: { Role: 'automation-admin' } }).Register(fixture.Routes)
            await fixture.Start({ AllowedHosts: ['console.example'] }, { Automation: gate })
            serviceCookie = await fixture.SignIn('agent:coordinator', ['ops'], { pragmatic_principal: 'service' })
            otherCookie = await fixture.SignIn('agent:other', ['ops'], { pragmatic_principal: 'service' })
            adminCookie = await fixture.SignIn('admin@x', ['automation-admin'])
            opsCookie = await fixture.SignIn('ops@x', ['ops'])
        })

        afterEach(async () => await fixture.Stop())

        it('shows a service principal only its own approvals, honouring status; a resolver sees all; a non-resolver human gets 403', async () =>
        {
            const mine = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { a: 1 } })
            const theirs = await fixture.Send('/api/sup', { Method: 'POST', Cookie: otherCookie, Json: { a: 2 } })
            assert.equal(mine.Status, 202)
            assert.equal(theirs.Status, 202)
            const mineId = (mine.Json().approval as { id: string }).id
            const now = new Date()
            await gate.Approvals.Create(OwnList.Stored('human-1', 'operator@x', new Date(now.getTime() - 1_000)), now)
            await gate.Approvals.Create(OwnList.Stored('mine-old', 'coordinator', new Date(now.getTime() - 2_000)), now)
            assert.equal(await gate.Approvals.Resolve('mine-old', ApprovalStatus.Refused, 'admin@x', 'no', undefined, now), true)

            const pending = await fixture.Send('/api/automation/approvals?status=pending', { Cookie: serviceCookie })
            assert.equal(pending.Status, 200)
            const pendingList = pending.Json().approvals as { id: string, link: string }[]
            assert.deepEqual(pendingList.map(a => a.id), [mineId])
            assert.equal(pendingList[0].link, OwnList.Base + '/?approval=' + mineId)

            const all = await fixture.Send('/api/automation/approvals', { Cookie: serviceCookie })
            assert.deepEqual((all.Json().approvals as { id: string }[]).map(a => a.id).sort(), [mineId, 'mine-old'].sort())

            const refused = await fixture.Send('/api/automation/approvals?status=refused', { Cookie: serviceCookie })
            assert.deepEqual((refused.Json().approvals as { id: string }[]).map(a => a.id), ['mine-old'])

            assert.equal((await fixture.Send('/api/automation/approvals?status=pending', { Cookie: opsCookie })).Status, 403)

            const resolver = await fixture.Send('/api/automation/approvals?status=pending', { Cookie: adminCookie })
            assert.equal(resolver.Status, 200)
            assert.equal((resolver.Json().approvals as unknown[]).length, 3)
        })

        it('caps a service principal\'s own list at 200', async () =>
        {
            const now = new Date()
            for (let i = 0; i < 205; i++)
            {
                await gate.Approvals.Create(OwnList.Stored('bulk-' + i, 'coordinator', new Date(now.getTime() - i * 1_000)), now)
            }
            const answer = await fixture.Send('/api/automation/approvals', { Cookie: serviceCookie })
            assert.equal(answer.Status, 200)
            assert.equal((answer.Json().approvals as unknown[]).length, 200)
        })

        it('carries the link in the 202 and in every approval view', async () =>
        {
            const queued = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { a: 1 } })
            const body = queued.Json().approval as { id: string, link: string }
            const link = OwnList.Base + '/?approval=' + body.id
            assert.equal(body.link, link)
            const again = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { a: 1 } })
            assert.equal((again.Json().approval as { link: string }).link, link)
            assert.equal((await fixture.Send('/api/automation/approvals/' + body.id, { Cookie: serviceCookie })).Json().link, link)
            assert.equal((await fixture.Send('/api/automation/approvals/' + body.id, { Cookie: adminCookie })).Json().link, link)
            const approved = await fixture.Send('/api/automation/approvals/' + body.id + '/approve', { Method: 'POST', Cookie: adminCookie, Json: {} })
            assert.equal(approved.Json().link, link)
            const other = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { a: 9 } })
            const otherId = (other.Json().approval as { id: string }).id
            const refused = await fixture.Send('/api/automation/approvals/' + otherId + '/refuse', { Method: 'POST', Cookie: adminCookie, Json: { reason: 'no' } })
            assert.equal(refused.Json().link, OwnList.Base + '/?approval=' + otherId)
        })
    })
})
