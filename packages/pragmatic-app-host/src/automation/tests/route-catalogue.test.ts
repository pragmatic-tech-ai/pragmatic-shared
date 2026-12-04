import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { RouteTable } from '../../routing/route-table.js'
import { RouteAuth } from '../../routing/route.js'
import type { RouteDefinition } from '../../routing/route.js'
import { HttpMethod } from '../../http/http-method.js'
import { AutomationCeiling } from '../automation-ceiling.js'
import { RouteCatalogue } from '../route-catalogue.js'

class Fixture
{
    public static Route(definition: Partial<RouteDefinition>): RouteDefinition
    {
        return { Method: HttpMethod.Post, Pattern: '/x', Auth: RouteAuth.Session, Handler: async () => undefined, ...definition }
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
})
