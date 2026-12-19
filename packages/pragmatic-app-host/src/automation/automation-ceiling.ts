/** The highest automation a catalogued action can ever receive — the reviewed, code-level security artifact.
 *  Ordered `None` < `Supervised` < `Autonomous`; `None` is the non-delegable floor (the wall). A runtime setting may
 *  lower an action below its ceiling or turn it off, never above it. See the permission-model design §5.1/§5.2. */
export enum AutomationCeiling
{
    /** The wall: never delegable to automation, whatever the runtime setting says. */
    None = 'none',
    /** Delegable, but a `Supervised` action needs a human step (the chat go-ahead, or the async approval queue). */
    Supervised = 'supervised',
    /** Delegable unattended: the agent does it and audits it. */
    Autonomous = 'autonomous',
}

/** Ordering and parsing helpers over AutomationCeiling. */
export class AutomationLevels
{
    private static readonly Order: readonly AutomationCeiling[] = [
        AutomationCeiling.None,
        AutomationCeiling.Supervised,
        AutomationCeiling.Autonomous,
    ]

    /** The level's position in the order: None lowest, Autonomous highest. */
    public static Rank(level: AutomationCeiling): number
    {
        return AutomationLevels.Order.indexOf(level)
    }

    /** The lower of the two levels. */
    public static Min(a: AutomationCeiling, b: AutomationCeiling): AutomationCeiling
    {
        return AutomationLevels.Rank(a) <= AutomationLevels.Rank(b) ? a : b
    }

    /** The higher of the two levels. */
    public static Max(a: AutomationCeiling, b: AutomationCeiling): AutomationCeiling
    {
        return AutomationLevels.Rank(a) >= AutomationLevels.Rank(b) ? a : b
    }

    /** The level named by exactly one of the enum's string values; anything else is undefined. */
    public static Parse(value: unknown): AutomationCeiling | undefined
    {
        return AutomationLevels.Order.find(level => level === value)
    }
}
