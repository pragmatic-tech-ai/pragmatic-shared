import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { AppHost } from '../app-host.js'
import { AppHostConfig } from '../app-host-config.js'
import { RouteTable } from '../../routing/route-table.js'
import { RouteAuth } from '../../routing/route.js'
import { HttpMethod } from '../../http/http-method.js'
import { AutomationCeiling } from '../../automation/automation-ceiling.js'
import { AutomationGate } from '../../automation/automation-gate.js'
import { InMemoryAutomationPolicyRepository } from '../../automation/automation-policy-repository.js'
import { InMemoryApprovalRepository } from '../../automation/approval-repository.js'

class Boot
{
    private static readonly Role = 'ops'

    public static Gate(): AutomationGate
    {
        return new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository())
    }

    /** A table with one governed POST route; `catalogued` gives it a valid id and ceiling, else it is incomplete. */
    public static Table(catalogued: boolean): RouteTable
    {
        const table = new RouteTable()
        const extra = catalogued ? { ActionId: 'platform.thing.change', Ceiling: AutomationCeiling.Supervised } : {}
        table.Add({ Method: HttpMethod.Post, Pattern: '/x', Auth: RouteAuth.Session, Role: Boot.Role, Handler: async () => undefined, ...extra })
        return table
    }
}

describe('AppHost automation boot assertion', () =>
{
    test('wiring a gate over an incomplete catalogue throws at construction (fail-closed before serving)', () =>
    {
        assert.throws(() => new AppHost(new AppHostConfig({}), { Routes: Boot.Table(false), Automation: Boot.Gate() }), /no catalogue action id/i)
    })

    test('wiring a gate over a complete catalogue constructs cleanly', () =>
    {
        assert.doesNotThrow(() => new AppHost(new AppHostConfig({}), { Routes: Boot.Table(true), Automation: Boot.Gate() }))
    })

    test('an incomplete catalogue without a gate is left to the per-request wall: construction does not assert', () =>
    {
        assert.doesNotThrow(() => new AppHost(new AppHostConfig({}), { Routes: Boot.Table(false) }))
    })
})
