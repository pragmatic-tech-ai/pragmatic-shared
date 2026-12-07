import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Surface from '../index.js'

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
    ]
}

test('index exports the Lane C1 automation surface', () =>
{
    const surface = Surface as unknown as Record<string, unknown>
    for (const name of ExportExpectations.Names)
    {
        assert.notEqual(typeof surface[name], 'undefined', `${name} is exported`)
    }
})
