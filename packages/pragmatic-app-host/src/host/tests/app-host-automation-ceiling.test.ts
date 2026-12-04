import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { HostFixture } from '../../tests/support/host-fixture.js'
import { HttpMethod } from '../../http/http-method.js'
import { RouteAuth } from '../../routing/route.js'
import { AutomationCeiling } from '../../automation/automation-ceiling.js'

class Routes
{
    private static readonly Role = 'ops'

    public static Declare(fixture: HostFixture, calls: string[]): void
    {
        fixture.Routes
            .Add({ Method: HttpMethod.Post, Pattern: '/api/auto', Auth: RouteAuth.Session, Role: Routes.Role, ActionId: 'platform.auto.do', Ceiling: AutomationCeiling.Autonomous, Handler: async ctx =>
            {
                calls.push('auto')
                ctx.WriteJson(200, { ran: true })
            } })
            .Add({ Method: HttpMethod.Post, Pattern: '/api/none', Auth: RouteAuth.Session, Role: Routes.Role, ActionId: 'platform.none.do', Ceiling: AutomationCeiling.None, Handler: async ctx =>
            {
                calls.push('none')
                ctx.WriteJson(200, { ran: true })
            } })
            .Add({ Method: HttpMethod.Post, Pattern: '/api/sup', Auth: RouteAuth.Session, Role: Routes.Role, ActionId: 'platform.sup.do', Ceiling: AutomationCeiling.Supervised, Handler: async ctx =>
            {
                calls.push('sup')
                ctx.WriteJson(200, { ran: true })
            } })
            .Add({ Method: HttpMethod.Post, Pattern: '/api/uncatalogued', Auth: RouteAuth.Session, Role: Routes.Role, Handler: async ctx =>
            {
                calls.push('uncatalogued')
                ctx.WriteJson(200, { ran: true })
            } })
            .Add({ Method: HttpMethod.Post, Pattern: '/api/search', Auth: RouteAuth.Session, Role: Routes.Role, Reads: true, Handler: async ctx =>
            {
                calls.push('search')
                ctx.WriteJson(200, { ran: true })
            } })
            .Add({ Method: HttpMethod.Get, Pattern: '/api/read', Auth: RouteAuth.Session, Role: Routes.Role, Handler: async ctx =>
            {
                calls.push('read')
                ctx.WriteJson(200, { ran: true })
            } })
    }
}

describe('AppHost automation-ceiling wall', () =>
{
    let fixture: HostFixture
    let calls: string[]
    let serviceCookie: string
    let humanCookie: string

    beforeEach(async () =>
    {
        fixture = new HostFixture()
        calls = []
        Routes.Declare(fixture, calls)
        await fixture.Start({ AllowedHosts: ['console.example'] })
        serviceCookie = await fixture.SignIn('agent:coordinator', ['ops'], { pragmatic_principal: 'service' })
        humanCookie = await fixture.SignIn('operator@pragmatic', ['ops'], { email: 'operator@pragmatic' })
    })

    afterEach(async () => await fixture.Stop())

    async function LastActor(): Promise<string | undefined>
    {
        const entries = await fixture.AuditRepository.Recent(1)
        return entries[0]?.Actor
    }

    it('runs an Autonomous mutation for a service principal and audits it as agent:<id>', async () =>
    {
        const answer = await fixture.Send('/api/auto', { Method: 'POST', Cookie: serviceCookie })
        assert.equal(answer.Status, 200)
        assert.deepEqual(answer.Json(), { ran: true })
        assert.deepEqual(calls, ['auto'])
        assert.equal(await LastActor(), 'agent:coordinator')
    })

    it('refuses a None mutation for a service principal (403 automation_forbidden), handler never runs, audited as agent:<id>', async () =>
    {
        const answer = await fixture.Send('/api/none', { Method: 'POST', Cookie: serviceCookie })
        assert.equal(answer.Status, 403)
        assert.deepEqual(answer.Json(), { error: 'automation_forbidden', action: 'platform.none.do', ceiling: 'none' })
        assert.deepEqual(calls, [])
        assert.equal(await LastActor(), 'agent:coordinator')
    })

    it('refuses a Supervised mutation for a service principal (403, ceiling supervised)', async () =>
    {
        const answer = await fixture.Send('/api/sup', { Method: 'POST', Cookie: serviceCookie })
        assert.equal(answer.Status, 403)
        assert.deepEqual(answer.Json(), { error: 'automation_forbidden', action: 'platform.sup.do', ceiling: 'supervised' })
        assert.deepEqual(calls, [])
    })

    it('refuses an un-ceilinged mutation for a service principal (fail-closed), handler never runs', async () =>
    {
        const answer = await fixture.Send('/api/uncatalogued', { Method: 'POST', Cookie: serviceCookie })
        assert.equal(answer.Status, 403)
        assert.equal(answer.Json().error, 'automation_forbidden')
        assert.deepEqual(calls, [])
    })

    it('runs a Reads-flagged mutation-method route for a service principal (exempt)', async () =>
    {
        const answer = await fixture.Send('/api/search', { Method: 'POST', Cookie: serviceCookie })
        assert.equal(answer.Status, 200)
        assert.deepEqual(calls, ['search'])
    })

    it('runs a non-mutating GET for a service principal', async () =>
    {
        const answer = await fixture.Send('/api/read', { Method: 'GET', Cookie: serviceCookie })
        assert.equal(answer.Status, 200)
        assert.deepEqual(calls, ['read'])
    })

    it('does not apply the wall to a human cookie session on a None route (authorization unchanged)', async () =>
    {
        const answer = await fixture.Send('/api/none', { Method: 'POST', Cookie: humanCookie })
        assert.equal(answer.Status, 200)
        assert.deepEqual(calls, ['none'])
        assert.equal(await LastActor(), 'operator@pragmatic')
    })
})
