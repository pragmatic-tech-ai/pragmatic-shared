import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { HostFixture } from '../../tests/support/host-fixture.js'
import { HttpMethod } from '../../http/http-method.js'
import { RouteAuth } from '../../routing/route.js'
import { AutomationCeiling } from '../../automation/automation-ceiling.js'
import { AutomationGate } from '../../automation/automation-gate.js'
import { InMemoryAutomationPolicyRepository } from '../../automation/automation-policy-repository.js'
import { InMemoryApprovalRepository } from '../../automation/approval-repository.js'
import { ApprovalStatus } from '../../automation/approval.js'

class Routes
{
    private static readonly Role = 'ops'

    public static Declare(fixture: HostFixture, calls: string[], control: { Fail: boolean }): void
    {
        fixture.Routes
            .Add({ Method: HttpMethod.Post, Pattern: '/api/flaky', Auth: RouteAuth.Session, Role: Routes.Role, ActionId: 'platform.flaky.do', Ceiling: AutomationCeiling.Supervised, Handler: async ctx =>
            {
                calls.push('flaky')
                await ctx.ReadJsonObject()
                if (control.Fail)
                {
                    throw new Error('boom')
                }
                ctx.WriteJson(200, { ran: true })
            } })
            .Add({ Method: HttpMethod.Post, Pattern: '/api/auto', Auth: RouteAuth.Session, Role: Routes.Role, ActionId: 'platform.auto.do', Ceiling: AutomationCeiling.Autonomous, Handler: async ctx =>
            {
                calls.push('auto')
                ctx.WriteJson(200, { echoed: await ctx.ReadJsonObject() })
            } })
            .Add({ Method: HttpMethod.Post, Pattern: '/api/sup', Auth: RouteAuth.Session, Role: Routes.Role, ActionId: 'platform.sup.do', Ceiling: AutomationCeiling.Supervised, Handler: async ctx =>
            {
                calls.push('sup')
                ctx.WriteJson(200, { echoed: await ctx.ReadJsonObject() })
            } })
            .Add({ Method: HttpMethod.Post, Pattern: '/api/none', Auth: RouteAuth.Session, Role: Routes.Role, ActionId: 'platform.none.do', Ceiling: AutomationCeiling.None, Handler: async ctx =>
            {
                calls.push('none')
                ctx.WriteJson(200, { ran: true })
            } })
            .Add({ Method: HttpMethod.Post, Pattern: '/api/small', Auth: RouteAuth.Session, Role: Routes.Role, ActionId: 'platform.small.do', Ceiling: AutomationCeiling.Supervised, BodyLimit: 32, Handler: async ctx =>
            {
                calls.push('small')
                ctx.WriteJson(200, { ran: true })
            } })
    }
}

describe('AppHost automation gate', () =>
{
    let fixture: HostFixture
    let calls: string[]
    let gate: AutomationGate
    let serviceCookie: string
    let humanCookie: string
    let control: { Fail: boolean }

    const clock = (): Date => new Date()

    beforeEach(async () =>
    {
        fixture = new HostFixture()
        calls = []
        control = { Fail: false }
        Routes.Declare(fixture, calls, control)
        gate = new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository(), clock)
        await fixture.Start({ AllowedHosts: ['console.example'] }, { Automation: gate })
        serviceCookie = await fixture.SignIn('agent:coordinator', ['ops'], { pragmatic_principal: 'service' })
        humanCookie = await fixture.SignIn('operator@x', ['ops'], { email: 'operator@x' })
    })

    afterEach(async () => await fixture.Stop())

    async function Pending(): Promise<number>
    {
        return (await gate.Approvals.List(undefined, clock(), 100)).length
    }

    it('runs an Autonomous route and the handler reads its buffered body, audited as the agent', async () =>
    {
        const answer = await fixture.Send('/api/auto', { Method: 'POST', Cookie: serviceCookie, Json: { a: 1 } })
        assert.equal(answer.Status, 200)
        assert.deepEqual(answer.Json(), { echoed: { a: 1 } })
        assert.deepEqual(calls, ['auto'])
        assert.equal((await fixture.AuditRepository.Recent(1))[0]?.Actor, 'agent:coordinator')
    })

    it('queues a Supervised route (202), dedupes an identical resend, redeems once, then conflicts', async () =>
    {
        const first = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { x: 1 } })
        assert.equal(first.Status, 202)
        const body = first.Json().approval as { id: string, status: string, action: string, expiresAt: string }
        assert.equal(body.status, 'pending')
        assert.equal(body.action, 'platform.sup.do')
        assert.equal(typeof body.id, 'string')
        assert.equal(typeof body.expiresAt, 'string')
        assert.equal('link' in body, false)
        assert.deepEqual(calls, [])

        const again = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { x: 1 } })
        assert.equal(again.Status, 202)
        assert.equal((again.Json().approval as { id: string }).id, body.id)
        assert.equal(await Pending(), 1)

        const queuedAudit = (await fixture.AuditRepository.Recent(1))[0]
        assert.equal(queuedAudit?.Actor, 'agent:coordinator')
        assert.equal(queuedAudit?.Status, 202)
        assert.equal(queuedAudit?.Note, 'approval ' + body.id + ' queued')

        const now = clock()
        assert.equal(await gate.Approvals.Resolve(body.id, ApprovalStatus.Approved, 'operator@x', undefined, new Date(now.getTime() + 3_600_000), now), true)

        const headers = { 'pragmatic-approval': body.id }
        const ran = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { x: 1 }, Headers: headers })
        assert.equal(ran.Status, 200)
        assert.deepEqual(ran.Json(), { echoed: { x: 1 } })
        assert.deepEqual(calls, ['sup'])
        const ranAudit = (await fixture.AuditRepository.Recent(1))[0]
        assert.equal(ranAudit?.Actor, 'agent:coordinator')
        assert.ok(String(ranAudit?.Note).includes('approved by'))

        const used = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { x: 1 }, Headers: headers })
        assert.equal(used.Status, 409)
        assert.deepEqual(used.Json(), { error: 'approval_conflict', reason: 'used' })
        assert.deepEqual(calls, ['sup'])
        const conflictAudit = (await fixture.AuditRepository.Recent(1))[0]
        assert.equal(conflictAudit?.Actor, 'agent:coordinator')
        assert.equal(conflictAudit?.Status, 409)
        assert.equal(conflictAudit?.Note, 'approval ' + body.id + ': used')
    })

    it('conflicts with reason digest when the approval header meets a different body', async () =>
    {
        const first = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { x: 1 } })
        const id = (first.Json().approval as { id: string }).id
        const now = clock()
        await gate.Approvals.Resolve(id, ApprovalStatus.Approved, 'operator@x', undefined, new Date(now.getTime() + 3_600_000), now)
        const other = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie, Json: { x: 2 }, Headers: { 'pragmatic-approval': id } })
        assert.equal(other.Status, 409)
        assert.deepEqual(other.Json(), { error: 'approval_conflict', reason: 'digest' })
        assert.deepEqual(calls, [])
    })

    it('refuses a None route with reason ceiling', async () =>
    {
        const answer = await fixture.Send('/api/none', { Method: 'POST', Cookie: serviceCookie, Json: {} })
        assert.equal(answer.Status, 403)
        assert.deepEqual(answer.Json(), { error: 'automation_forbidden', action: 'platform.none.do', ceiling: 'none', reason: 'ceiling' })
        assert.deepEqual(calls, [])
        const refuseAudit = (await fixture.AuditRepository.Recent(1))[0]
        assert.equal(refuseAudit?.Actor, 'agent:coordinator')
        assert.equal(refuseAudit?.Status, 403)
    })

    it('leaves a human session untouched: runs the Supervised route and creates no approval', async () =>
    {
        const answer = await fixture.Send('/api/sup', { Method: 'POST', Cookie: humanCookie, Json: { x: 1 } })
        assert.equal(answer.Status, 200)
        assert.deepEqual(calls, ['sup'])
        assert.equal(await Pending(), 0)
    })

    it('answers 413 for an oversized service body and creates no approval', async () =>
    {
        const answer = await fixture.Send('/api/small', { Method: 'POST', Cookie: serviceCookie, Json: { pad: 'x'.repeat(200) } })
        assert.equal(answer.Status, 413)
        assert.deepEqual(calls, [])
        assert.equal(await Pending(), 0)
    })

    it('answers 413 from ReadBytes when no Content-Length is declared, and creates no approval', async () =>
    {
        const answer = await fixture.Send('/api/small', { Method: 'POST', Cookie: serviceCookie, Headers: { 'content-type': 'application/json', 'transfer-encoding': 'chunked' }, Body: JSON.stringify({ pad: 'x'.repeat(200) }) })
        assert.equal(answer.Status, 413)
        assert.deepEqual(calls, [])
        assert.equal(await Pending(), 0)
    })

    it('releases the approval when the action fails, so the same ticket redeems again and commits on success', async () =>
    {
        const first = await fixture.Send('/api/flaky', { Method: 'POST', Cookie: serviceCookie, Json: { x: 1 } })
        assert.equal(first.Status, 202)
        const id = (first.Json().approval as { id: string }).id
        const now = clock()
        assert.equal(await gate.Approvals.Resolve(id, ApprovalStatus.Approved, 'operator@x', undefined, new Date(now.getTime() + 3_600_000), now), true)
        const headers = { 'pragmatic-approval': id }

        // The handler throws: the response is 500 and the approval is released back to Approved — not burned.
        control.Fail = true
        const failed = await fixture.Send('/api/flaky', { Method: 'POST', Cookie: serviceCookie, Json: { x: 1 }, Headers: headers })
        assert.equal(failed.Status, 500)
        assert.deepEqual(calls, ['flaky'])
        assert.equal((await gate.Approvals.Get(id))?.StatusAt(clock()), ApprovalStatus.Approved)

        // The same approval redeems again; this time the action succeeds and the ticket is spent.
        control.Fail = false
        const ran = await fixture.Send('/api/flaky', { Method: 'POST', Cookie: serviceCookie, Json: { x: 1 }, Headers: headers })
        assert.equal(ran.Status, 200)
        assert.deepEqual(ran.Json(), { ran: true })
        assert.deepEqual(calls, ['flaky', 'flaky'])
        assert.equal((await gate.Approvals.Get(id))?.StatusAt(clock()), ApprovalStatus.Used)

        // Spent now: a third redeem conflicts used.
        const used = await fixture.Send('/api/flaky', { Method: 'POST', Cookie: serviceCookie, Json: { x: 1 }, Headers: headers })
        assert.equal(used.Status, 409)
        assert.deepEqual(used.Json(), { error: 'approval_conflict', reason: 'used' })
    })
})
