import type { HttpMethod } from '../http/http-method.js'
import { HttpMethods } from '../http/http-method.js'
import type { Route } from '../routing/route-table.js'
import type { AutomationCeiling } from './automation-ceiling.js'
import { AutomationLevels } from './automation-ceiling.js'
import type { ActionProbe } from './action-variant.js'

/** One catalogued mutating action: its stable id, reviewed ceiling, and the route it guards. */
export interface CatalogueEntry
{
    ActionId: string
    Ceiling: AutomationCeiling
    Method: HttpMethod
    Pattern: string
    /** True for a discriminated variant entry; false for the route's own (fallback) entry. */
    Variant: boolean
}

/** The automation catalogue over a console's live route table: it projects the catalogued mutations (Of) and asserts
 *  the completeness invariant (AssertComplete) — every mutating route carries a well-shaped action id and a ceiling,
 *  with no duplicate ids. Read-method routes and routes flagged `Reads` are exempt. No pipeline behaviour here; the
 *  gate that reads the ceiling is a later plan. */
export class RouteCatalogue
{
    private static readonly ActionIdShape = /^(platform|tenant|ledger|cabinet)\.[a-z0-9-]+\.[a-z0-9-]+$/
    private static readonly MissingIdMessage = 'Mutating route has no catalogue action id: '
    private static readonly MissingCeilingMessage = 'Catalogued route has no automation ceiling: '
    private static readonly BadIdMessage = 'Catalogue action id is not <console>.<area>.<verb>: '
    private static readonly BadVariantIdMessage = 'Catalogue variant id is not <console>.<area>.<verb>: '
    private static readonly FallbackNotRestrictiveMessage = 'Route fallback ceiling must be the most restrictive: '
    private static readonly DuplicateIdMessage = 'Duplicate catalogue action id: '
    private static readonly RouteSeparator = ' '

    /** Every catalogued mutation in the set, in route order: the exempt routes (reads) drop out. */
    public static Of(routes: readonly Route[]): readonly CatalogueEntry[]
    {
        const entries: CatalogueEntry[] = []
        for (const route of routes)
        {
            if (!RouteCatalogue.Governs(route))
            {
                continue
            }
            entries.push({
                ActionId: route.ActionId ?? '',
                // Safe: AssertComplete validates every governed route carries a ceiling at startup,
                // and the gate refuses an un-ceilinged governed route at runtime.
                Ceiling: route.Ceiling!,
                Method: route.Method,
                Pattern: route.Definition.Pattern,
                Variant: false,
            })
            for (const variant of route.Definition.Variants ?? [])
            {
                entries.push({
                    ActionId: variant.ActionId,
                    Ceiling: variant.Ceiling,
                    Method: route.Method,
                    Pattern: route.Definition.Pattern,
                    Variant: true,
                })
            }
        }
        return entries
    }

    /** Throw unless every mutating, non-read route carries a well-shaped action id and a ceiling, ids all distinct. */
    public static AssertComplete(routes: readonly Route[]): void
    {
        const seen = new Set<string>()
        for (const route of routes)
        {
            if (!RouteCatalogue.Governs(route))
            {
                continue
            }
            const where = route.Method + RouteCatalogue.RouteSeparator + route.Definition.Pattern
            const actionId = route.ActionId
            if (actionId === undefined || actionId.length === 0)
            {
                throw new Error(RouteCatalogue.MissingIdMessage + where)
            }
            if (!RouteCatalogue.ActionIdShape.test(actionId))
            {
                throw new Error(RouteCatalogue.BadIdMessage + actionId + RouteCatalogue.RouteSeparator + where)
            }
            if (route.Ceiling === undefined)
            {
                throw new Error(RouteCatalogue.MissingCeilingMessage + where)
            }
            if (seen.has(actionId))
            {
                throw new Error(RouteCatalogue.DuplicateIdMessage + actionId)
            }
            seen.add(actionId)
            for (const variant of route.Definition.Variants ?? [])
            {
                if (!RouteCatalogue.ActionIdShape.test(variant.ActionId))
                {
                    throw new Error(RouteCatalogue.BadVariantIdMessage + variant.ActionId)
                }
                if (seen.has(variant.ActionId))
                {
                    throw new Error(RouteCatalogue.DuplicateIdMessage + variant.ActionId)
                }
                seen.add(variant.ActionId)
                if (AutomationLevels.Rank(route.Ceiling) > AutomationLevels.Rank(variant.Ceiling))
                {
                    throw new Error(RouteCatalogue.FallbackNotRestrictiveMessage + where)
                }
            }
        }
    }

    /** The action a request resolves to: the first variant whose Applies is true (a throw counts as false), else the
     *  route's own id and ceiling as the fallback. */
    public static Resolve(route: Route, probe: ActionProbe): { ActionId: string | undefined, Ceiling: AutomationCeiling | undefined }
    {
        for (const variant of route.Definition.Variants ?? [])
        {
            let applies = false
            try
            {
                applies = variant.Applies(probe)
            }
            catch
            {
                applies = false
            }
            if (applies)
            {
                return { ActionId: variant.ActionId, Ceiling: variant.Ceiling }
            }
        }
        return { ActionId: route.ActionId, Ceiling: route.Ceiling }
    }

    /** Whether the catalogue governs this route: a catalogued mutation — a mutating method that is not flagged `Reads`.
     *  Read-method routes and `Reads` routes escape the catalogue (and the automation-ceiling wall that reads this). */
    public static Governs(route: Route): boolean
    {
        return HttpMethods.IsMutating(route.Method) && !route.Reads
    }
}
