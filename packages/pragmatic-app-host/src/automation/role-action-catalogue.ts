import { ClaimsAuthorizer } from '../authz/claims-authorizer.js'
import { RouteAuth } from '../routing/route.js'
import type { Route } from '../routing/route-table.js'
import { RouteCatalogue } from './route-catalogue.js'

/** What kind of caller requirement a route names. */
export enum RoleRequirementKind
{
    TenantRole = 'tenant-role',
    ApplicationRole = 'application-role',
    AnySignedIn = 'any-signed-in',
    Public = 'public',
}

/**
 * A frozen value object naming one role requirement a route can be admitted by.
 *
 * The enumeration is per console: it is derived from one console's route table. Application-role names are
 * console-local, the bare app-role name the console's routes carry (realm claims qualify it by application). A
 * projector merging several consoles must therefore qualify application roles by console/application.
 */
export class RoleRef
{
    private static readonly PublicName = ''
    private static readonly KeySeparator = ':'

    public static readonly AnySignedIn: RoleRef = new RoleRef(RoleRequirementKind.AnySignedIn, ClaimsAuthorizer.AnySignedIn)
    public static readonly Public: RoleRef = new RoleRef(RoleRequirementKind.Public, RoleRef.PublicName)

    private constructor(
        public readonly Kind: RoleRequirementKind,
        public readonly Name: string,
    )
    {
        Object.freeze(this)
    }

    public static TenantRole(name: string): RoleRef
    {
        return new RoleRef(RoleRequirementKind.TenantRole, name)
    }

    public static ApplicationRole(name: string): RoleRef
    {
        return new RoleRef(RoleRequirementKind.ApplicationRole, name)
    }

    /** True for the projectable kinds: a tenant role or an application role. */
    public get IsNamedRole(): boolean
    {
        return this.Kind === RoleRequirementKind.TenantRole || this.Kind === RoleRequirementKind.ApplicationRole
    }

    public Key(): string
    {
        return `${this.Kind}${RoleRef.KeySeparator}${this.Name}`
    }

    public Equals(other: RoleRef): boolean
    {
        return this.Key() === other.Key()
    }
}

/** The catalogued action ids reachable when the caller satisfies Role alone, sorted and de-duplicated. */
export interface RoleActionSet
{
    readonly Role: RoleRef
    readonly Actions: readonly string[]
}

/** A read-only enumeration of role → actions. */
export interface IRoleActionCatalogue
{
    All(): readonly RoleActionSet[]
}

/** The role→actions enumeration derived from a console's live route table. Read-only: it takes routes in and exposes
 *  sets out; nothing here writes policy or ceilings. */
export class RouteRoleActionCatalogue implements IRoleActionCatalogue
{
    private static readonly UnreachableActionMessage = 'Catalogued action is reachable by no role: '

    private constructor(private readonly sets: readonly RoleActionSet[])
    {
    }

    public static Of(routes: readonly Route[]): RouteRoleActionCatalogue
    {
        const refs = new Map<string, RoleRef>()
        const actions = new Map<string, Set<string>>()
        for (const route of routes)
        {
            if (!RouteCatalogue.Governs(route))
            {
                continue
            }
            const ids: string[] = []
            if (route.ActionId !== undefined && route.ActionId.length > 0)
            {
                ids.push(route.ActionId)
            }
            for (const variant of route.Definition.Variants ?? [])
            {
                ids.push(variant.ActionId)
            }
            if (ids.length === 0)
            {
                continue
            }
            for (const ref of RouteRoleActionCatalogue.RefsFor(route))
            {
                const key = ref.Key()
                refs.set(key, ref)
                const bucket = actions.get(key) ?? new Set<string>()
                for (const id of ids)
                {
                    bucket.add(id)
                }
                actions.set(key, bucket)
            }
        }
        const sets: RoleActionSet[] = []
        for (const [key, ref] of refs)
        {
            sets.push(Object.freeze({ Role: ref, Actions: Object.freeze([...(actions.get(key) ?? [])].sort()) }))
        }
        return new RouteRoleActionCatalogue(Object.freeze(sets))
    }

    public All(): readonly RoleActionSet[]
    {
        return this.sets
    }

    /** Throw unless the route catalogue is itself complete (RouteCatalogue.AssertComplete, whose precise missing or
     *  invalid id message wins) and every catalogued action id is attributed to at least one role requirement. */
    public static AssertComplete(routes: readonly Route[]): void
    {
        RouteCatalogue.AssertComplete(routes)
        const attributed = new Set(RouteRoleActionCatalogue.Of(routes).All().flatMap(s => s.Actions))
        for (const entry of RouteCatalogue.Of(routes))
        {
            if (!attributed.has(entry.ActionId))
            {
                throw new Error(RouteRoleActionCatalogue.UnreachableActionMessage + entry.ActionId)
            }
        }
    }

    private static RefsFor(route: Route): readonly RoleRef[]
    {
        if (route.Definition.Auth === RouteAuth.Public)
        {
            return [RoleRef.Public]
        }
        const refs: RoleRef[] = []
        for (const role of RouteRoleActionCatalogue.Listed(route.Definition.Role))
        {
            refs.push(role === ClaimsAuthorizer.AnySignedIn ? RoleRef.AnySignedIn : RoleRef.TenantRole(role))
        }
        for (const appRole of RouteRoleActionCatalogue.Listed(route.Definition.AppRole))
        {
            if (appRole !== ClaimsAuthorizer.AnySignedIn)
            {
                refs.push(RoleRef.ApplicationRole(appRole))
            }
        }
        return refs
    }

    private static Listed(roles: string | readonly string[] | undefined): readonly string[]
    {
        return roles === undefined ? [] : typeof roles === 'string' ? [roles] : roles
    }
}
