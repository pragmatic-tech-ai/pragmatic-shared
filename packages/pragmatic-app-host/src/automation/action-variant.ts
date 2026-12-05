import type { AutomationCeiling } from './automation-ceiling.js'

/** What a request offers a variant to decide on: the route's path parameters and its parsed JSON body, if any. */
export interface ActionProbe
{
    Params: ReadonlyMap<string, string>
    Body: Record<string, unknown> | undefined
}

/** One discriminated action on a route: its own id and ceiling, and the test for when it applies to a request. */
export interface ActionVariant
{
    ActionId: string
    Ceiling: AutomationCeiling
    Applies: (probe: ActionProbe) => boolean
}
