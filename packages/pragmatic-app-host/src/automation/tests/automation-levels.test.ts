import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { AutomationCeiling, AutomationLevels } from '../automation-ceiling.js'

describe('AutomationLevels', () =>
{
    test('Rank orders None < Supervised < Autonomous', () =>
    {
        assert.ok(AutomationLevels.Rank(AutomationCeiling.None) < AutomationLevels.Rank(AutomationCeiling.Supervised))
        assert.ok(AutomationLevels.Rank(AutomationCeiling.Supervised) < AutomationLevels.Rank(AutomationCeiling.Autonomous))
    })

    test('Min returns the lower level', () =>
    {
        assert.equal(AutomationLevels.Min(AutomationCeiling.Autonomous, AutomationCeiling.Supervised), AutomationCeiling.Supervised)
        assert.equal(AutomationLevels.Min(AutomationCeiling.None, AutomationCeiling.Autonomous), AutomationCeiling.None)
        assert.equal(AutomationLevels.Min(AutomationCeiling.Supervised, AutomationCeiling.Supervised), AutomationCeiling.Supervised)
    })

    test('Parse accepts only the three enum strings', () =>
    {
        assert.equal(AutomationLevels.Parse('none'), AutomationCeiling.None)
        assert.equal(AutomationLevels.Parse('supervised'), AutomationCeiling.Supervised)
        assert.equal(AutomationLevels.Parse('autonomous'), AutomationCeiling.Autonomous)
        assert.equal(AutomationLevels.Parse('x'), undefined)
        assert.equal(AutomationLevels.Parse(2), undefined)
        assert.equal(AutomationLevels.Parse(undefined), undefined)
        assert.equal(AutomationLevels.Parse(null), undefined)
        assert.equal(AutomationLevels.Parse({}), undefined)
        assert.equal(AutomationLevels.Parse('None'), undefined)
    })
})
