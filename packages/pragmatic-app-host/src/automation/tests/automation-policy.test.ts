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

const F = PolicyFixture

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
    assert.equal(F.Policy([]).EffectiveLevel(F.Auto, AutomationCeiling.Autonomous, 'c1'), AutomationCeiling.Autonomous)
})

test('EffectiveLevel: a * setting lowers', () =>
{
    const p = F.Policy([{ ActionId: F.Auto, Principal: '*', Level: AutomationCeiling.Supervised }])
    assert.equal(p.EffectiveLevel(F.Auto, AutomationCeiling.Autonomous, 'c1'), AutomationCeiling.Supervised)
})

test('EffectiveLevel: an exact principal overrides * both ways', () =>
{
    const lower = F.Policy([
        { ActionId: F.Auto, Principal: '*', Level: AutomationCeiling.Autonomous },
        { ActionId: F.Auto, Principal: 'c1', Level: AutomationCeiling.None },
    ])
    assert.equal(lower.EffectiveLevel(F.Auto, AutomationCeiling.Autonomous, 'c1'), AutomationCeiling.None)
    assert.equal(lower.EffectiveLevel(F.Auto, AutomationCeiling.Autonomous, 'c2'), AutomationCeiling.Autonomous)
    const higher = F.Policy([
        { ActionId: F.Auto, Principal: '*', Level: AutomationCeiling.None },
        { ActionId: F.Auto, Principal: 'c1', Level: AutomationCeiling.Supervised },
    ])
    assert.equal(higher.EffectiveLevel(F.Auto, AutomationCeiling.Autonomous, 'c1'), AutomationCeiling.Supervised)
    assert.equal(higher.EffectiveLevel(F.Auto, AutomationCeiling.Autonomous, 'c2'), AutomationCeiling.None)
})

test('EffectiveLevel: the kill switch gives None even for an Autonomous action', () =>
{
    const p = F.Policy([], false)
    assert.equal(p.EffectiveLevel(F.Auto, AutomationCeiling.Autonomous, 'c1'), AutomationCeiling.None)
})

test('EffectiveLevel: a stored setting above the ceiling is clamped', () =>
{
    const p = F.Policy([{ ActionId: F.Sup, Principal: '*', Level: AutomationCeiling.Autonomous }])
    assert.equal(p.EffectiveLevel(F.Sup, AutomationCeiling.Supervised, 'c1'), AutomationCeiling.Supervised)
})

test('Validate: a valid policy has no errors', () =>
{
    const p = F.Policy([{ ActionId: F.Auto, Principal: '*', Level: AutomationCeiling.Supervised }, { ActionId: F.Sup, Principal: 'client-1', Level: AutomationCeiling.None }])
    assert.deepEqual(AutomationPolicyRules.Validate(p, F.Catalogue()), [])
})

test('Validate: unknown action id', () =>
{
    const errors = AutomationPolicyRules.Validate(F.Policy([{ ActionId: 'x.y.z', Principal: '*', Level: AutomationCeiling.None }]), F.Catalogue())
    assert.equal(errors.length, 1)
    assert.ok(errors[0].endsWith('x.y.z'))
})

test('Validate: level above the ceiling', () =>
{
    const errors = AutomationPolicyRules.Validate(F.Policy([{ ActionId: F.Sup, Principal: '*', Level: AutomationCeiling.Autonomous }]), F.Catalogue())
    assert.equal(errors.length, 1)
    assert.ok(errors[0].includes(F.Sup))
})

test('Validate: bad principal', () =>
{
    const errors = AutomationPolicyRules.Validate(F.Policy([{ ActionId: F.Auto, Principal: 'Bad Principal', Level: AutomationCeiling.None }]), F.Catalogue())
    assert.equal(errors.length, 1)
    assert.ok(errors[0].endsWith('Bad Principal'))
})

test('Validate: duplicate (action, principal) pair', () =>
{
    const s = { ActionId: F.Auto, Principal: 'c1', Level: AutomationCeiling.None }
    const errors = AutomationPolicyRules.Validate(F.Policy([s, { ...s }]), F.Catalogue())
    assert.equal(errors.length, 1)
    assert.ok(errors[0].endsWith(F.Auto + '/c1'))
})

test('Validate: ticket lifetime out of range', () =>
{
    assert.equal(AutomationPolicyRules.Validate(F.Policy([], true, 299_999), F.Catalogue()).length, 1)
    assert.equal(AutomationPolicyRules.Validate(F.Policy([], true, 604_800_001), F.Catalogue()).length, 1)
    assert.equal(AutomationPolicyRules.Validate(F.Policy([], true, 300_000), F.Catalogue()).length, 0)
})

test('Validate: pending lifetime out of range', () =>
{
    assert.equal(AutomationPolicyRules.Validate(F.Policy([], true, 86_400_000, 3_599_999), F.Catalogue()).length, 1)
    assert.equal(AutomationPolicyRules.Validate(F.Policy([], true, 86_400_000, 2_592_000_001), F.Catalogue()).length, 1)
    assert.equal(AutomationPolicyRules.Validate(F.Policy([], true, 86_400_000, 3_600_000), F.Catalogue()).length, 0)
})

test('Validate: reports every error, not just the first', () =>
{
    const p = F.Policy([{ ActionId: 'x.y.z', Principal: '*', Level: AutomationCeiling.None }], true, 1, 1)
    assert.equal(AutomationPolicyRules.Validate(p, F.Catalogue()).length, 3)
})

test('FromJson(ToJson()) round-trips', () =>
{
    const p = new AutomationPolicy(false, [{ ActionId: F.Auto, Principal: 'c1', Level: AutomationCeiling.Supervised }], 400_000, 4_000_000, 'op@example.com', new Date(Date.UTC(2026, 11, 5)))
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
