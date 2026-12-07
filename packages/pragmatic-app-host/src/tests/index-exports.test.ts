import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Surface from '../index.js'
import type { IRoleActionCatalogue, RoleActionSet } from '../index.js'

class ExportExpectations
{
    public static readonly Names: readonly string[] = [
        'AutomationLevels',
        'AutomationPolicy',
        'AutomationPolicyRules',
        'InMemoryAutomationPolicyRepository',
        'SqlAutomationPolicyRepository',
        'SqlAutomationPolicyMigrations',
        'Approval',
        'ApprovalStatus',
        'RequestDigest',
        'ApprovalPreview',
        'InMemoryApprovalRepository',
        'SqlApprovalRepository',
        'SqlApprovalMigrations',
        'AutomationGate',
        'AutomationEndpoint',
        'CatalogueConsole',
        'AutomationLinks',
        'ApprovalNotice',
        'ApprovalNotifyError',
        'RouteRoleActionCatalogue',
        'RoleRef',
        'RoleRequirementKind',
    ]
}

test('index exports the automation surface', () =>
{
    const surface = Surface as unknown as Record<string, unknown>
    for (const name of ExportExpectations.Names)
    {
        assert.notEqual(typeof surface[name], 'undefined', `${name} is exported`)
    }
})

test('index exports the role-action types', () =>
{
    // Type-only probe: it exists to prove the type exports resolve under `npm run typecheck`; nothing runs here.
    const probe: { Catalogue?: IRoleActionCatalogue, Set?: RoleActionSet } = {}
    assert.deepEqual(probe, {})
})
