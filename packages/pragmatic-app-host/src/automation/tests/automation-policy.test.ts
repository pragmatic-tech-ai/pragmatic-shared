import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AutomationCeiling } from '../automation-ceiling.js'
import { AutomationPolicy, AutomationPolicyRules } from '../automation-policy.js'
import type { AutomationSetting } from '../automation-policy.js'
import type { CatalogueEntry } from '../route-catalogue.js'
import { HttpMethod } from '../../http/http-method.js'

class PolicyFixture
{
    public static readonly Auto = 'tenant.hive.restart'
    public static readonly Sup = 'tenant.hive.destroy'

    public static Policy(settings: AutomationSetting[], enabled = true, ticket = 86_400_000, pending = 604_800_000): AutomationPolicy
    {
        return new AutomationPolicy(enabled, settings, ticket, pending, undefined, undefined)
    }

    public static Entry(id: string, ceiling: AutomationCeiling): CatalogueEntry
    {
        return { ActionId: id, Ceiling: ceiling, Method: HttpMethod.Post, Pattern: '/x', Variant: false }
    }

    public static Catalogue(): CatalogueEntry[]
    {
        return [PolicyFixture.Entry(PolicyFixture.Auto, AutomationCeiling.Autonomous), PolicyFixture.Entry(PolicyFixture.Sup, AutomationCeiling.Supervised)]
    }
}

test('Default: enabled, no settings, 24h / 7d', () =>
{
    const d = AutomationPolicy.Default()
    assert.equal(d.Enabled, true)
    assert.deepEqual(d.Settings, [])
    assert.equal(d.TicketLifetimeMs, 86_400_000)
    assert.equal(d.PendingLifetimeMs, 604_800_000)
    assert.equal(d.UpdatedBy, undefined)
    assert.equal(d.UpdatedAt, undefined)
})

test('EffectiveLevel: an empty policy gives the ceiling', () =>
{
    assert.equal(PolicyFixture.Policy([]).EffectiveLevel(PolicyFixture.Auto, AutomationCeiling.Autonomous, 'c1'), AutomationCeiling.Autonomous)
})

test('EffectiveLevel: a * setting lowers', () =>
{
    const p = PolicyFixture.Policy([{ ActionId: PolicyFixture.Auto, Principal: '*', Level: AutomationCeiling.Supervised }])
    assert.equal(p.EffectiveLevel(PolicyFixture.Auto, AutomationCeiling.Autonomous, 'c1'), AutomationCeiling.Supervised)
})

test('EffectiveLevel: an exact principal overrides * both ways', () =>
{
    const lower = PolicyFixture.Policy([
        { ActionId: PolicyFixture.Auto, Principal: '*', Level: AutomationCeiling.Autonomous },
        { ActionId: PolicyFixture.Auto, Principal: 'c1', Level: AutomationCeiling.None },
    ])
    assert.equal(lower.EffectiveLevel(PolicyFixture.Auto, AutomationCeiling.Autonomous, 'c1'), AutomationCeiling.None)
    assert.equal(lower.EffectiveLevel(PolicyFixture.Auto, AutomationCeiling.Autonomous, 'c2'), AutomationCeiling.Autonomous)
    const higher = PolicyFixture.Policy([
        { ActionId: PolicyFixture.Auto, Principal: '*', Level: AutomationCeiling.None },
        { ActionId: PolicyFixture.Auto, Principal: 'c1', Level: AutomationCeiling.Supervised },
    ])
    assert.equal(higher.EffectiveLevel(PolicyFixture.Auto, AutomationCeiling.Autonomous, 'c1'), AutomationCeiling.Supervised)
    assert.equal(higher.EffectiveLevel(PolicyFixture.Auto, AutomationCeiling.Autonomous, 'c2'), AutomationCeiling.None)
})

test('EffectiveLevel: the kill switch gives None even for an Autonomous action', () =>
{
    const p = PolicyFixture.Policy([], false)
    assert.equal(p.EffectiveLevel(PolicyFixture.Auto, AutomationCeiling.Autonomous, 'c1'), AutomationCeiling.None)
})

test('EffectiveLevel: a stored setting above the ceiling is clamped', () =>
{
    const p = PolicyFixture.Policy([{ ActionId: PolicyFixture.Sup, Principal: '*', Level: AutomationCeiling.Autonomous }])
    assert.equal(p.EffectiveLevel(PolicyFixture.Sup, AutomationCeiling.Supervised, 'c1'), AutomationCeiling.Supervised)
})

test('EffectiveLevel: an exact-principal setting above the ceiling is clamped', () =>
{
    const p = PolicyFixture.Policy([{ ActionId: PolicyFixture.Sup, Principal: 'c1', Level: AutomationCeiling.Autonomous }])
    assert.equal(p.EffectiveLevel(PolicyFixture.Sup, AutomationCeiling.Supervised, 'c1'), AutomationCeiling.Supervised)
})

test('Validate: NaN and non-integer lifetimes are rejected', () =>
{
    assert.equal(AutomationPolicyRules.Validate(PolicyFixture.Policy([], true, NaN), PolicyFixture.Catalogue()).length, 1)
    assert.equal(AutomationPolicyRules.Validate(PolicyFixture.Policy([], true, 300_000.5), PolicyFixture.Catalogue()).length, 1)
    assert.equal(AutomationPolicyRules.Validate(PolicyFixture.Policy([], true, 86_400_000, NaN), PolicyFixture.Catalogue()).length, 1)
    assert.equal(AutomationPolicyRules.Validate(PolicyFixture.Policy([], true, 86_400_000, 3_600_000.5), PolicyFixture.Catalogue()).length, 1)
})

test('Validate: a valid policy has no errors', () =>
{
    const p = PolicyFixture.Policy([{ ActionId: PolicyFixture.Auto, Principal: '*', Level: AutomationCeiling.Supervised }, { ActionId: PolicyFixture.Sup, Principal: 'client-1', Level: AutomationCeiling.None }])
    assert.deepEqual(AutomationPolicyRules.Validate(p, PolicyFixture.Catalogue()), [])
})

test('Validate: unknown action id', () =>
{
    const errors = AutomationPolicyRules.Validate(PolicyFixture.Policy([{ ActionId: 'x.y.z', Principal: '*', Level: AutomationCeiling.None }]), PolicyFixture.Catalogue())
    assert.equal(errors.length, 1)
    assert.ok(errors[0].endsWith('x.y.z'))
})

test('Validate: level above the ceiling', () =>
{
    const errors = AutomationPolicyRules.Validate(PolicyFixture.Policy([{ ActionId: PolicyFixture.Sup, Principal: '*', Level: AutomationCeiling.Autonomous }]), PolicyFixture.Catalogue())
    assert.equal(errors.length, 1)
    assert.ok(errors[0].includes(PolicyFixture.Sup))
})

test('Validate: bad principal', () =>
{
    const errors = AutomationPolicyRules.Validate(PolicyFixture.Policy([{ ActionId: PolicyFixture.Auto, Principal: 'Bad Principal', Level: AutomationCeiling.None }]), PolicyFixture.Catalogue())
    assert.equal(errors.length, 1)
    assert.ok(errors[0].endsWith('Bad Principal'))
})

test('Validate: duplicate (action, principal) pair', () =>
{
    const s = { ActionId: PolicyFixture.Auto, Principal: 'c1', Level: AutomationCeiling.None }
    const errors = AutomationPolicyRules.Validate(PolicyFixture.Policy([s, { ...s }]), PolicyFixture.Catalogue())
    assert.equal(errors.length, 1)
    assert.ok(errors[0].endsWith(PolicyFixture.Auto + '/c1'))
})

test('Validate: ticket lifetime out of range', () =>
{
    assert.equal(AutomationPolicyRules.Validate(PolicyFixture.Policy([], true, 299_999), PolicyFixture.Catalogue()).length, 1)
    assert.equal(AutomationPolicyRules.Validate(PolicyFixture.Policy([], true, 604_800_001), PolicyFixture.Catalogue()).length, 1)
    assert.equal(AutomationPolicyRules.Validate(PolicyFixture.Policy([], true, 300_000), PolicyFixture.Catalogue()).length, 0)
})

test('Validate: pending lifetime out of range', () =>
{
    assert.equal(AutomationPolicyRules.Validate(PolicyFixture.Policy([], true, 86_400_000, 3_599_999), PolicyFixture.Catalogue()).length, 1)
    assert.equal(AutomationPolicyRules.Validate(PolicyFixture.Policy([], true, 86_400_000, 2_592_000_001), PolicyFixture.Catalogue()).length, 1)
    assert.equal(AutomationPolicyRules.Validate(PolicyFixture.Policy([], true, 86_400_000, 3_600_000), PolicyFixture.Catalogue()).length, 0)
})

test('Validate: reports every error, not just the first', () =>
{
    const p = PolicyFixture.Policy([{ ActionId: 'x.y.z', Principal: '*', Level: AutomationCeiling.None }], true, 1, 1)
    assert.equal(AutomationPolicyRules.Validate(p, PolicyFixture.Catalogue()).length, 3)
})

test('FromJson(ToJson()) round-trips', () =>
{
    const p = new AutomationPolicy(false, [{ ActionId: PolicyFixture.Auto, Principal: 'c1', Level: AutomationCeiling.Supervised }], 400_000, 4_000_000, 'op@example.com', new Date(Date.UTC(2026, 11, 5)))
    assert.deepEqual(AutomationPolicy.FromJson(p.ToJson()), p)
    assert.deepEqual(AutomationPolicy.FromJson(AutomationPolicy.Default().ToJson()), AutomationPolicy.Default())
})

test('ToJson has the persisted document shape', () =>
{
    const j = AutomationPolicy.Default().ToJson()
    assert.deepEqual(j, { schema: 1, enabled: true, settings: [], ticketLifetimeMs: 86_400_000, pendingLifetimeMs: 604_800_000, updatedBy: null, updatedAt: null })
})

test('FromJson rejects junk', () =>
{
    const good = AutomationPolicy.Default().ToJson()
    const bad: unknown[] = [
        undefined, null, 'x', [], {},
        { ...good, schema: 2 },
        { ...good, enabled: 'yes' },
        { ...good, settings: [{ action: 'a', principal: '*', level: 'bogus' }] },
        { ...good, settings: [{ action: 1, principal: '*', level: 'none' }] },
        { ...good, ticketLifetimeMs: '5' },
    ]
    for (const value of bad)
    {
        assert.throws(() => AutomationPolicy.FromJson(value))
    }
})
