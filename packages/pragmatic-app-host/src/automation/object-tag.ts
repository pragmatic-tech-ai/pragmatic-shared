import { AutomationCeiling, AutomationLevels } from './automation-ceiling.js'

/** A predefined tag on a platform object (a tenant, environment or hive). Tags carry an automation profile: how much
 *  autonomy an action of a given impact may receive on an object that bears the tag. The set is fixed — one reviewed
 *  source of truth, so every tag's ceiling profile is auditable (permission-model design §5). An object is untagged
 *  by default, which the gate reads as Production (the safe floor). */
export enum ObjectTag
{
    /** A real staff or customer resource — the implicit default. Mutations stay supervised; a tag never frees them. */
    Production = 'production',
    /** An ephemeral resource (e.g. an e2e test tenant): safe to create and churn (mutate) autonomously. */
    Temporary = 'temporary',
    /** A resource marked for disposal: safe to tear down (delete) autonomously. */
    Teardown = 'teardown',
}

/** The kind of platform object a tag sits on. The gate names it when it resolves a target's tags through an
 *  IObjectTagSource. */
export enum ObjectKind
{
    Tenant = 'tenant',
    Environment = 'environment',
    Hive = 'hive',
}

/** What a catalogued action does to its target object, for tag purposes. A tag grants per impact, so Temporary can
 *  free creation/mutation without freeing deletion, and Teardown the reverse. Irreversible is the hard‑capped class:
 *  no tag ever grants it autonomy, so a genuinely destructive action stays at its code ceiling whatever the tags. */
export enum ObjectImpact
{
    Create = 'create',
    Mutate = 'mutate',
    Delete = 'delete',
    Irreversible = 'irreversible',
}

/** Declares that a route's action is governed by its target object's tags. The gate reads the object's id from the
 *  path parameter `Param`, treats it as an object of `Kind`, and folds the tag profile for `Impact` into the effective
 *  level (clamped by the code ceiling). A route without this is unaffected by tags. */
export interface ObjectTagGovernance
{
    Kind: ObjectKind
    Param: string
    Impact: ObjectImpact
}

/** Resolves the tags currently on a platform object. The gate consults it only for a route that declares
 *  ObjectTagGovernance; a lookup that finds nothing, or throws, is treated as an untagged (Production) object, so a
 *  missing source or an unknown object fails closed to the supervised floor. */
export interface IObjectTagSource
{
    TagsOf(kind: ObjectKind, id: string): Promise<readonly ObjectTag[]>
}

/** The fixed tag set and its automation profile: the ceiling a set of tags grants for an action of a given impact. */
export class ObjectTags
{
    public static readonly All: readonly ObjectTag[] = Object.values(ObjectTag)

    /** The ceiling a single tag grants for an action of the given impact. Production grants at most Supervised for
     *  every impact — a tag never hands production autonomy. A test tag grants Autonomous only for the impacts it
     *  frees, Supervised otherwise; no tag grants autonomy for an Irreversible action. */
    private static Grant(tag: ObjectTag, impact: ObjectImpact): AutomationCeiling
    {
        if (impact === ObjectImpact.Irreversible)
        {
            return AutomationCeiling.Supervised
        }
        if (tag === ObjectTag.Temporary && (impact === ObjectImpact.Create || impact === ObjectImpact.Mutate))
        {
            return AutomationCeiling.Autonomous
        }
        if (tag === ObjectTag.Teardown && impact === ObjectImpact.Delete)
        {
            return AutomationCeiling.Autonomous
        }
        return AutomationCeiling.Supervised
    }

    /** The ceiling the object's tag set grants for the impact. Production wins (most restrictive): if Production is
     *  present, or the set is empty — the untagged / unknown object — the grant is the supervised floor, so a test tag
     *  can never free a production object. Otherwise the most permissive grant among the present test tags applies, so
     *  an object tagged both Temporary and Teardown is autonomous to create and to tear down. The result is folded
     *  into the gate's level with AutomationLevels.Min, so it only ever lowers autonomy below the code ceiling. */
    public static GrantFor(tags: readonly ObjectTag[], impact: ObjectImpact): AutomationCeiling
    {
        if (tags.length === 0 || tags.includes(ObjectTag.Production))
        {
            return ObjectTags.Grant(ObjectTag.Production, impact)
        }
        let granted = AutomationCeiling.None
        for (const tag of tags)
        {
            granted = AutomationLevels.Max(granted, ObjectTags.Grant(tag, impact))
        }
        return granted
    }

    /** The tag named by exactly one of the enum's string values; anything else is undefined. */
    public static Parse(value: unknown): ObjectTag | undefined
    {
        return ObjectTags.All.find(tag => tag === value)
    }
}
