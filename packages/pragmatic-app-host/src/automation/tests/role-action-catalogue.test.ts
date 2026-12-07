import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { RouteTable } from '../../routing/route-table.js'
import { RouteAuth } from '../../routing/route.js'
import type { RouteDefinition } from '../../routing/route.js'
import { HttpMethod } from '../../http/http-method.js'
import { RealmRoleClaims } from '@pragmatic-tech-ai/pragmatic-identity'
import { AuthorizationOutcome, ClaimsAuthorizer } from '../../authz/claims-authorizer.js'
import { SessionRecord } from '../../session/session-record.js'
import { SessionClaims } from '../../session/session-claims.js'
import { SessionPolicy } from '../../session/session-policy.js'
import type { Route } from '../../routing/route-table.js'
import { AutomationCeiling } from '../automation-ceiling.js'
import type { ActionProbe, ActionVariant } from '../action-variant.js'
import { RoleRef, RoleRequirementKind, RouteRoleActionCatalogue } from '../role-action-catalogue.js'
import type { RoleActionSet } from '../role-action-catalogue.js'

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

    /** A session holding just the one named role, in the claim ClaimsAuthorizer reads for its kind. */
    public static SessionHolding(role: RoleRef): SessionRecord
    {
        const claim = role.Kind === RoleRequirementKind.TenantRole ? RealmRoleClaims.RolesClaim : RealmRoleClaims.AppRolesClaim
        const now = new Date()
        return new SessionRecord('id', 'alice', SessionClaims.From({ [claim]: [role.Name] }), now, new Date(now.getTime() + 1000), now, new SessionPolicy(1000))
    }

    /** Every catalogued id a governed route contributes: its own id plus its variants'. */
    public static IdsOf(route: Route): readonly string[]
    {
        const ids = route.ActionId === undefined || route.ActionId.length === 0 ? [] : [route.ActionId]
        return [...ids, ...(route.Definition.Variants ?? []).map(v => v.ActionId)]
    }

    public static ActionsFor(sets: readonly RoleActionSet[], role: RoleRef): readonly string[] | undefined
    {
        return sets.find(s => s.Role.Equals(role))?.Actions
    }
}

describe('RoleRef', () =>
{
    test('TenantRole and ApplicationRole carry kind and name', () =>
    {
        assert.equal(RoleRef.TenantRole('admin').Kind, RoleRequirementKind.TenantRole)
        assert.equal(RoleRef.TenantRole('admin').Name, 'admin')
        assert.equal(RoleRef.ApplicationRole('finance').Kind, RoleRequirementKind.ApplicationRole)
        assert.equal(RoleRef.ApplicationRole('finance').Name, 'finance')
    })

    test('AnySignedIn and Public are singletons with their fixed names', () =>
    {
        assert.equal(RoleRef.AnySignedIn.Kind, RoleRequirementKind.AnySignedIn)
        assert.equal(RoleRef.AnySignedIn.Name, ClaimsAuthorizer.AnySignedIn)
        assert.equal(RoleRef.Public.Kind, RoleRequirementKind.Public)
        assert.equal(RoleRef.Public.Name, '')
        assert.equal(RoleRef.AnySignedIn, RoleRef.AnySignedIn)
    })

    test('IsNamedRole is true only for the two named kinds', () =>
    {
        assert.equal(RoleRef.TenantRole('a').IsNamedRole, true)
        assert.equal(RoleRef.ApplicationRole('a').IsNamedRole, true)
        assert.equal(RoleRef.AnySignedIn.IsNamedRole, false)
        assert.equal(RoleRef.Public.IsNamedRole, false)
    })

    test('Key and Equals distinguish a tenant role from an app role of the same name', () =>
    {
        const tenant = RoleRef.TenantRole('admin')
        const app = RoleRef.ApplicationRole('admin')
        assert.notEqual(tenant.Key(), app.Key())
        assert.equal(tenant.Equals(app), false)
        assert.equal(tenant.Equals(RoleRef.TenantRole('admin')), true)
    })
})

describe('RouteRoleActionCatalogue', () =>
{
    test('Of attributes a route to both its tenant Role and its AppRole', () =>
    {
        const routes = Fixture.Table(Fixture.Route({ Role: 'admin', AppRole: 'environment-admin', ActionId: 'tenant.env.target', Ceiling: AutomationCeiling.Supervised })).All()
        const sets = RouteRoleActionCatalogue.Of(routes).All()
        assert.deepEqual(Fixture.ActionsFor(sets, RoleRef.TenantRole('admin')), ['tenant.env.target'])
        assert.deepEqual(Fixture.ActionsFor(sets, RoleRef.ApplicationRole('environment-admin')), ['tenant.env.target'])
    })

    test('Of attributes the fallback and every variant id to the same ref', () =>
    {
        const routes = Fixture.Table(Fixture.Route({
            Role: 'admin',
            ActionId: 'platform.tenant.update',
            Ceiling: AutomationCeiling.Supervised,
            Variants: [
                Fixture.Variant('platform.tenant.suspend', AutomationCeiling.Supervised, () => true),
                Fixture.Variant('platform.tenant.resume', AutomationCeiling.Supervised, () => false),
            ],
        })).All()
        const sets = RouteRoleActionCatalogue.Of(routes).All()
        assert.deepEqual(Fixture.ActionsFor(sets, RoleRef.TenantRole('admin')), ['platform.tenant.resume', 'platform.tenant.suspend', 'platform.tenant.update'])
    })

    test('Of attributes an AnySignedIn mutation to AnySignedIn only', () =>
    {
        const routes = Fixture.Table(Fixture.Route({ Role: ClaimsAuthorizer.AnySignedIn, ActionId: 'platform.self.verb', Ceiling: AutomationCeiling.Supervised })).All()
        const sets = RouteRoleActionCatalogue.Of(routes).All()
        assert.equal(sets.length, 1)
        assert.deepEqual(Fixture.ActionsFor(sets, RoleRef.AnySignedIn), ['platform.self.verb'])
        assert.equal(sets.filter(s => s.Role.IsNamedRole).length, 0)
    })

    test('Of attributes a Public mutation to Public', () =>
    {
        const routes = Fixture.Table(Fixture.Route({ Auth: RouteAuth.Public, ActionId: 'platform.open.verb', Ceiling: AutomationCeiling.Supervised })).All()
        const sets = RouteRoleActionCatalogue.Of(routes).All()
        assert.deepEqual(Fixture.ActionsFor(sets, RoleRef.Public), ['platform.open.verb'])
    })

    test('Of attributes a role list to each role, with actions sorted and de-duplicated', () =>
    {
        const routes = Fixture.Table(
            Fixture.Route({ Pattern: '/a', Role: ['a', 'b'], ActionId: 'platform.zeta.verb', Ceiling: AutomationCeiling.Supervised }),
            Fixture.Route({ Pattern: '/b', Role: ['a', 'a'], ActionId: 'platform.alpha.verb', Ceiling: AutomationCeiling.Supervised }),
        ).All()
        const sets = RouteRoleActionCatalogue.Of(routes).All()
        assert.deepEqual(Fixture.ActionsFor(sets, RoleRef.TenantRole('a')), ['platform.alpha.verb', 'platform.zeta.verb'])
        assert.deepEqual(Fixture.ActionsFor(sets, RoleRef.TenantRole('b')), ['platform.zeta.verb'])
    })

    test('Of attributes a mixed [AnySignedIn, role] list to both', () =>
    {
        const routes = Fixture.Table(Fixture.Route({ Role: [ClaimsAuthorizer.AnySignedIn, 'admin'], ActionId: 'platform.mix.verb', Ceiling: AutomationCeiling.Supervised })).All()
        const sets = RouteRoleActionCatalogue.Of(routes).All()
        assert.deepEqual(Fixture.ActionsFor(sets, RoleRef.AnySignedIn), ['platform.mix.verb'])
        assert.deepEqual(Fixture.ActionsFor(sets, RoleRef.TenantRole('admin')), ['platform.mix.verb'])
    })

    test('All returns an immutable enumeration', () =>
    {
        const routes = Fixture.Table(Fixture.Route({ Role: 'admin', ActionId: 'platform.a.verb', Ceiling: AutomationCeiling.Supervised })).All()
        const sets = RouteRoleActionCatalogue.Of(routes).All()
        assert.equal(Object.isFrozen(sets), true)
        assert.equal(Object.isFrozen(sets[0]), true)
        assert.equal(Object.isFrozen(sets[0].Actions), true)
    })

    test('AssertComplete surfaces the catalogue missing-id message for a governed route without an id', () =>
    {
        const routes = Fixture.Table(Fixture.Route({ Role: 'admin', Pattern: '/noid' })).All()
        assert.throws(() => RouteRoleActionCatalogue.AssertComplete(routes), /no catalogue action id: POST \/noid/)
    })

    test('Of skips ungoverned routes (reads)', () =>
    {
        const routes = Fixture.Table(Fixture.Route({ Method: HttpMethod.Get, Role: 'admin' })).All()
        assert.equal(RouteRoleActionCatalogue.Of(routes).All().length, 0)
    })

    test('AssertComplete passes a complete table', () =>
    {
        const routes = Fixture.Table(Fixture.Route({ Role: 'admin', ActionId: 'platform.a.verb', Ceiling: AutomationCeiling.Supervised })).All()
        assert.doesNotThrow(() => RouteRoleActionCatalogue.AssertComplete(routes))
    })

    test('AssertComplete throws for a Session mutation with an id but no role', () =>
    {
        const routes = Fixture.Table(Fixture.Route({ ActionId: 'platform.orphan.verb', Ceiling: AutomationCeiling.Supervised })).All()
        assert.throws(() => RouteRoleActionCatalogue.AssertComplete(routes), /platform\.orphan\.verb/)
    })

    test('AssertComplete passes a table whose only routes are reads', () =>
    {
        const routes = Fixture.Table(Fixture.Route({ Method: HttpMethod.Get })).All()
        assert.doesNotThrow(() => RouteRoleActionCatalogue.AssertComplete(routes))
    })

    test('floor safety: the catalogue is read-only, with no policy or ceiling mutator', () =>
    {
        const instanceMethods = Object.getOwnPropertyNames(RouteRoleActionCatalogue.prototype).filter(n => n !== 'constructor')
        assert.deepEqual(instanceMethods, ['All'])
        const staticMethods = Object.getOwnPropertyNames(RouteRoleActionCatalogue)
            .filter(n => typeof (RouteRoleActionCatalogue as unknown as Record<string, unknown>)[n] === 'function')
            .sort()
        assert.ok(staticMethods.includes('Of'))
        assert.ok(staticMethods.includes('AssertComplete'))
        const mutator = /^(Set|Add|Remove|Write|Update|Delete|Clear)/
        assert.deepEqual([...staticMethods, ...instanceMethods].filter(n => mutator.test(n)), [])
        assert.equal(Object.isFrozen(RoleRef.TenantRole('a')), true)
        assert.equal(Object.isFrozen(RoleRef.AnySignedIn), true)
        assert.equal(Object.isFrozen(RoleRef.Public), true)
    })

    test('a governed route that contributes no action id never lists its role', () =>
    {
        const routes = Fixture.Table(Fixture.Route({ Role: 'admin', ActionId: '', Ceiling: AutomationCeiling.Supervised })).All()
        assert.equal(RouteRoleActionCatalogue.Of(routes).All().length, 0)
    })
})

describe('RouteRoleActionCatalogue agrees with ClaimsAuthorizer', () =>
{
    const mixed = (): readonly Route[] => Fixture.Table(
        Fixture.Route({ Pattern: '/both', Role: 'admin', AppRole: 'finance', ActionId: 'x.both.verb', Ceiling: AutomationCeiling.Supervised }),
        Fixture.Route({ Pattern: '/list', Role: ['admin', 'ops'], ActionId: 'x.list.verb', Ceiling: AutomationCeiling.Supervised }),
        Fixture.Route({ Pattern: '/star', Role: ClaimsAuthorizer.AnySignedIn, ActionId: 'x.star.verb', Ceiling: AutomationCeiling.Supervised }),
        Fixture.Route({ Pattern: '/variant', AppRole: ['finance', 'auditor'], ActionId: 'x.variant.base', Ceiling: AutomationCeiling.Supervised, Variants: [Fixture.Variant('x.variant.alt', AutomationCeiling.Supervised, () => true)] }),
        Fixture.Route({ Pattern: '/public', Auth: RouteAuth.Public, ActionId: 'x.public.verb', Ceiling: AutomationCeiling.Supervised }),
        Fixture.Route({ Pattern: '/only-ops', Role: 'ops', ActionId: 'x.ops.verb', Ceiling: AutomationCeiling.Supervised }),
    ).All()

    test('every action credited to a named role is allowed by the authorizer for a session holding just that role', () =>
    {
        const routes = mixed()
        const authorizer = new ClaimsAuthorizer()
        const named = RouteRoleActionCatalogue.Of(routes).All().filter(s => s.Role.IsNamedRole)
        assert.ok(named.length >= 4, 'the table yields several named roles')
        for (const set of named)
        {
            const session = Fixture.SessionHolding(set.Role)
            for (const action of set.Actions)
            {
                const owners = routes.filter(r => Fixture.IdsOf(r).includes(action))
                assert.ok(owners.length > 0, action)
                for (const route of owners)
                {
                    assert.equal(authorizer.Authorize(route.Definition, session), AuthorizationOutcome.Allowed, `${set.Role.Key()} -> ${action}`)
                }
            }
        }
    })

    test('a named role is not credited with an action whose route the authorizer denies it', () =>
    {
        const routes = mixed()
        const authorizer = new ClaimsAuthorizer()
        const sets = RouteRoleActionCatalogue.Of(routes).All()
        const admin = RoleRef.TenantRole('admin')
        const session = Fixture.SessionHolding(admin)
        const denied = routes.find(r => r.Definition.Pattern === '/only-ops') as Route
        assert.equal(authorizer.Authorize(denied.Definition, session), AuthorizationOutcome.Forbidden)
        assert.equal(Fixture.ActionsFor(sets, admin)?.includes('x.ops.verb'), false)
        for (const set of sets.filter(x => x.Role.IsNamedRole))
        {
            const held = Fixture.SessionHolding(set.Role)
            for (const route of routes.filter(r => authorizer.Authorize(r.Definition, held) !== AuthorizationOutcome.Allowed))
            {
                for (const id of Fixture.IdsOf(route))
                {
                    assert.equal(set.Actions.includes(id), false, `${set.Role.Key()} must not list ${id}`)
                }
            }
        }
    })
})
