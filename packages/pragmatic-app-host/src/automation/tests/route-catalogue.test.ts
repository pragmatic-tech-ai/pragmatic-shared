import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { RouteTable } from '../../routing/route-table.js'
import { RouteAuth } from '../../routing/route.js'
import type { RouteDefinition } from '../../routing/route.js'
import { HttpMethod } from '../../http/http-method.js'
import { AutomationCeiling } from '../automation-ceiling.js'
import type { ActionProbe, ActionVariant } from '../action-variant.js'
import { RouteCatalogue } from '../route-catalogue.js'

class Fixture
{
    public static Route(definition: Partial<RouteDefinition>): RouteDefinition
    {
        return { Method: HttpMethod.Post, Pattern: '/x', Auth: RouteAuth.Session, Handler: async () => undefined, ...definition }
    }

    public static Variant(actionId: string, ceiling: AutomationCeiling, applies: (probe: ActionProbe) => boolean): ActionVariant
    {
        return { ActionId: actionId, Ceiling: ceiling, Applies: applies }
    }

    public static Table(...definitions: readonly RouteDefinition[]): RouteTable
    {
        const table = new RouteTable()
        for (const definition of definitions)
        {
            table.Add(definition)
        }
        return table
    }
}

describe('RouteCatalogue', () =>
{
    test('a mutating route missing its action id fails completeness, naming the method and pattern', () =>
    {
        const routes = Fixture.Table(Fixture.Route({ Method: HttpMethod.Post, Pattern: '/x' })).All()
        assert.throws(() => RouteCatalogue.AssertComplete(routes), /POST \/x/)
    })

    test('a mutating route with an off-shape action id fails completeness, naming the bad id', () =>
    {
        const routes = Fixture.Table(Fixture.Route({ ActionId: 'badid', Ceiling: AutomationCeiling.Supervised })).All()
        assert.throws(() => RouteCatalogue.AssertComplete(routes), /badid/)
    })

    test('two routes sharing one action id fail completeness as a duplicate', () =>
    {
        const routes = Fixture.Table(
            Fixture.Route({ Pattern: '/a', ActionId: 'platform.tenant.create', Ceiling: AutomationCeiling.Supervised }),
            Fixture.Route({ Pattern: '/b', ActionId: 'platform.tenant.create', Ceiling: AutomationCeiling.Supervised }),
        ).All()
        assert.throws(() => RouteCatalogue.AssertComplete(routes), /duplicate/i)
    })

    test('a GET route with no action id is exempt', () =>
    {
        const routes = Fixture.Table(Fixture.Route({ Method: HttpMethod.Get, Pattern: '/read', Auth: RouteAuth.Public })).All()
        assert.doesNotThrow(() => RouteCatalogue.AssertComplete(routes))
    })

    test('a mutating route flagged Reads is exempt even with no action id', () =>
    {
        const routes = Fixture.Table(Fixture.Route({ Method: HttpMethod.Post, Pattern: '/search', Reads: true })).All()
        assert.doesNotThrow(() => RouteCatalogue.AssertComplete(routes))
    })

    test('Of() returns one entry per catalogued route, carrying its ceiling, method and pattern', () =>
    {
        const routes = Fixture.Table(
            Fixture.Route({ Method: HttpMethod.Get, Pattern: '/read', Auth: RouteAuth.Public }),
            Fixture.Route({ Method: HttpMethod.Post, Pattern: '/search', Reads: true }),
            Fixture.Route({ Method: HttpMethod.Post, Pattern: '/a', ActionId: 'platform.tenant.create', Ceiling: AutomationCeiling.Supervised }),
            Fixture.Route({ Method: HttpMethod.Delete, Pattern: '/b', ActionId: 'platform.tenant.delete', Ceiling: AutomationCeiling.None }),
        ).All()
        const entries = RouteCatalogue.Of(routes)
        assert.equal(entries.length, 2)
        assert.deepEqual(
            entries.map(entry => ({ ActionId: entry.ActionId, Ceiling: entry.Ceiling, Method: entry.Method, Pattern: entry.Pattern })),
            [
                { ActionId: 'platform.tenant.create', Ceiling: AutomationCeiling.Supervised, Method: HttpMethod.Post, Pattern: '/a' },
                { ActionId: 'platform.tenant.delete', Ceiling: AutomationCeiling.None, Method: HttpMethod.Delete, Pattern: '/b' },
            ],
        )
    })

    test('a variant id that is off-shape fails completeness', () =>
    {
        const routes = Fixture.Table(Fixture.Route({
            ActionId: 'platform.tenant.update', Ceiling: AutomationCeiling.Supervised,
            Variants: [Fixture.Variant('bad', AutomationCeiling.Supervised, () => true)],
        })).All()
        assert.throws(() => RouteCatalogue.AssertComplete(routes), /Catalogue variant id is not <console>\.<area>\.<verb>: bad/)
    })

    test('a variant id duplicating another id fails completeness', () =>
    {
        const routes = Fixture.Table(
            Fixture.Route({ Pattern: '/a', ActionId: 'platform.tenant.create', Ceiling: AutomationCeiling.Supervised }),
            Fixture.Route({
                Pattern: '/b', ActionId: 'platform.tenant.update', Ceiling: AutomationCeiling.Supervised,
                Variants: [Fixture.Variant('platform.tenant.create', AutomationCeiling.Supervised, () => true)],
            }),
        ).All()
        assert.throws(() => RouteCatalogue.AssertComplete(routes), /Duplicate catalogue action id: platform\.tenant\.create/)
    })

    test('a fallback ceiling ranking above a variant fails completeness', () =>
    {
        const routes = Fixture.Table(Fixture.Route({
            Pattern: '/a', ActionId: 'platform.tenant.update', Ceiling: AutomationCeiling.Autonomous,
            Variants: [Fixture.Variant('platform.tenant.rename', AutomationCeiling.Supervised, () => true)],
        })).All()
        assert.throws(() => RouteCatalogue.AssertComplete(routes), /Route fallback ceiling must be the most restrictive: POST \/a/)
    })

    test('a fallback at or below every variant passes completeness', () =>
    {
        const routes = Fixture.Table(Fixture.Route({
            ActionId: 'platform.tenant.update', Ceiling: AutomationCeiling.Supervised,
            Variants: [Fixture.Variant('platform.tenant.rename', AutomationCeiling.Autonomous, () => true)],
        })).All()
        assert.doesNotThrow(() => RouteCatalogue.AssertComplete(routes))
    })

    test('Of() lists the fallback then each variant with Variant flags', () =>
    {
        const routes = Fixture.Table(Fixture.Route({
            Pattern: '/a', ActionId: 'platform.tenant.update', Ceiling: AutomationCeiling.Supervised,
            Variants: [Fixture.Variant('platform.tenant.rename', AutomationCeiling.Autonomous, () => true)],
        })).All()
        assert.deepEqual(RouteCatalogue.Of(routes), [
            { ActionId: 'platform.tenant.update', Ceiling: AutomationCeiling.Supervised, Method: HttpMethod.Post, Pattern: '/a', Variant: false },
            { ActionId: 'platform.tenant.rename', Ceiling: AutomationCeiling.Autonomous, Method: HttpMethod.Post, Pattern: '/a', Variant: true },
        ])
    })

    test('Resolve picks the first variant applying by param', () =>
    {
        const route = Fixture.Table(Fixture.Route({
            ActionId: 'platform.tenant.update', Ceiling: AutomationCeiling.None,
            Variants: [
                Fixture.Variant('platform.tenant.a', AutomationCeiling.Supervised, probe => probe.Params.get('kind') === 'a'),
                Fixture.Variant('platform.tenant.b', AutomationCeiling.Autonomous, probe => probe.Params.get('kind') === 'b'),
            ],
        })).All()[0]
        const resolved = RouteCatalogue.Resolve(route, { Params: new Map([['kind', 'b']]), Body: undefined })
        assert.deepEqual(resolved, { ActionId: 'platform.tenant.b', Ceiling: AutomationCeiling.Autonomous })
    })

    test('Resolve picks the first variant applying by body field', () =>
    {
        const route = Fixture.Table(Fixture.Route({
            ActionId: 'platform.tenant.update', Ceiling: AutomationCeiling.None,
            Variants: [
                Fixture.Variant('platform.tenant.a', AutomationCeiling.Supervised, probe => probe.Body?.mode === 'a'),
                Fixture.Variant('platform.tenant.b', AutomationCeiling.Supervised, probe => probe.Body?.mode === 'b'),
            ],
        })).All()[0]
        const resolved = RouteCatalogue.Resolve(route, { Params: new Map(), Body: { mode: 'b' } })
        assert.equal(resolved.ActionId, 'platform.tenant.b')
    })

    test('Resolve skips a throwing variant and continues to a later applying variant', () =>
    {
        const route = Fixture.Table(Fixture.Route({
            ActionId: 'platform.tenant.update', Ceiling: AutomationCeiling.None,
            Variants: [
                Fixture.Variant('platform.tenant.a', AutomationCeiling.Supervised, () => { throw new Error('boom') }),
                Fixture.Variant('platform.tenant.b', AutomationCeiling.Autonomous, () => true),
            ],
        })).All()[0]
        const resolved = RouteCatalogue.Resolve(route, { Params: new Map(), Body: { mode: 'a' } })
        assert.deepEqual(resolved, { ActionId: 'platform.tenant.b', Ceiling: AutomationCeiling.Autonomous })
    })

    test('Resolve falls back when Body is undefined and the variants guard for it', () =>
    {
        const route = Fixture.Table(Fixture.Route({
            ActionId: 'platform.tenant.update', Ceiling: AutomationCeiling.None,
            Variants: [Fixture.Variant('platform.tenant.a', AutomationCeiling.Supervised, probe => probe.Body?.mode === 'a')],
        })).All()[0]
        const resolved = RouteCatalogue.Resolve(route, { Params: new Map(), Body: undefined })
        assert.deepEqual(resolved, { ActionId: 'platform.tenant.update', Ceiling: AutomationCeiling.None })
    })

    test('Resolve falls back when none applies, when Body is undefined, and when Applies throws', () =>
    {
        const route = Fixture.Table(Fixture.Route({
            ActionId: 'platform.tenant.update', Ceiling: AutomationCeiling.None,
            Variants: [
                Fixture.Variant('platform.tenant.a', AutomationCeiling.Supervised, probe => probe.Body!.mode === 'a'),
                Fixture.Variant('platform.tenant.b', AutomationCeiling.Supervised, () => false),
            ],
        })).All()[0]
        const fallback = { ActionId: 'platform.tenant.update', Ceiling: AutomationCeiling.None }
        assert.deepEqual(RouteCatalogue.Resolve(route, { Params: new Map(), Body: undefined }), fallback)
        assert.deepEqual(RouteCatalogue.Resolve(route, { Params: new Map(), Body: { mode: 'z' } }), fallback)
    })
})
