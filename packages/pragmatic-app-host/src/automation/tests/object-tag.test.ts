import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { AutomationCeiling } from '../automation-ceiling.js'
import { ObjectImpact, ObjectTag, ObjectTags } from '../object-tag.js'

describe('ObjectTags.GrantFor', () =>
{
    test('an untagged object is the production floor: supervised for every impact', () =>
    {
        for (const impact of Object.values(ObjectImpact))
        {
            assert.equal(ObjectTags.GrantFor([], impact), AutomationCeiling.Supervised)
        }
    })

    test('temporary frees create and mutate, not delete', () =>
    {
        assert.equal(ObjectTags.GrantFor([ObjectTag.Temporary], ObjectImpact.Create), AutomationCeiling.Autonomous)
        assert.equal(ObjectTags.GrantFor([ObjectTag.Temporary], ObjectImpact.Mutate), AutomationCeiling.Autonomous)
        assert.equal(ObjectTags.GrantFor([ObjectTag.Temporary], ObjectImpact.Delete), AutomationCeiling.Supervised)
    })

    test('teardown frees delete, not create or mutate', () =>
    {
        assert.equal(ObjectTags.GrantFor([ObjectTag.Teardown], ObjectImpact.Delete), AutomationCeiling.Autonomous)
        assert.equal(ObjectTags.GrantFor([ObjectTag.Teardown], ObjectImpact.Create), AutomationCeiling.Supervised)
        assert.equal(ObjectTags.GrantFor([ObjectTag.Teardown], ObjectImpact.Mutate), AutomationCeiling.Supervised)
    })

    test('temporary+teardown is the most permissive of the two per impact', () =>
    {
        const both = [ObjectTag.Temporary, ObjectTag.Teardown]
        assert.equal(ObjectTags.GrantFor(both, ObjectImpact.Create), AutomationCeiling.Autonomous)
        assert.equal(ObjectTags.GrantFor(both, ObjectImpact.Delete), AutomationCeiling.Autonomous)
    })

    test('no tag frees an irreversible action', () =>
    {
        assert.equal(ObjectTags.GrantFor([ObjectTag.Temporary, ObjectTag.Teardown], ObjectImpact.Irreversible), AutomationCeiling.Supervised)
        assert.equal(ObjectTags.GrantFor([ObjectTag.Temporary], ObjectImpact.Irreversible), AutomationCeiling.Supervised)
    })

    test('production present dominates any test tag (most restrictive wins)', () =>
    {
        assert.equal(ObjectTags.GrantFor([ObjectTag.Production, ObjectTag.Temporary], ObjectImpact.Create), AutomationCeiling.Supervised)
        assert.equal(ObjectTags.GrantFor([ObjectTag.Production, ObjectTag.Teardown], ObjectImpact.Delete), AutomationCeiling.Supervised)
    })

    test('never grants the None floor — a grant is always supervised or above', () =>
    {
        for (const tag of ObjectTags.All)
        {
            for (const impact of Object.values(ObjectImpact))
            {
                assert.notEqual(ObjectTags.GrantFor([tag], impact), AutomationCeiling.None)
            }
        }
    })
})

describe('ObjectTags.Parse', () =>
{
    test('parses a known tag value and rejects anything else', () =>
    {
        assert.equal(ObjectTags.Parse('temporary'), ObjectTag.Temporary)
        assert.equal(ObjectTags.Parse('production'), ObjectTag.Production)
        assert.equal(ObjectTags.Parse('nope'), undefined)
        assert.equal(ObjectTags.Parse(42), undefined)
        assert.equal(ObjectTags.Parse(null), undefined)
    })
})
