/**
 * How much the platform reaches into a hive (hive management levels design §4). The wire values are the customer
 * API's `HiveLevel` values. Standalone never enrols, so it never appears on the agent channel.
 */
export enum HiveLevel
{
    Standalone = 'standalone',
    Enrolled = 'enrolled',
    Delegated = 'delegated',
    Hosted = 'hosted',
}

export class HiveLevels
{
    public static readonly All: readonly HiveLevel[] = Object.values(HiveLevel)
    /** The levels a hive enrols at (Standalone never enrols). */
    public static readonly Enrolling: readonly HiveLevel[] = [HiveLevel.Enrolled, HiveLevel.Delegated, HiveLevel.Hosted]
    /** The levels the console may self-enrol a hive at over the agent channel; a Hosted hive is enrolled by its host agent, not by this call. */
    public static readonly SelfEnrolling: readonly HiveLevel[] = [HiveLevel.Enrolled, HiveLevel.Delegated]
    /**
     * The levels managed by signed intents: every enrolling level, one unified mechanism. How a verified intent is
     * applied is the hive's own level's to decide (IntentAdmission) — Enrolled waits for the customer admin's approval,
     * Delegated and Hosted apply directly (a Hosted hive is on our machines, so the control plane applies its intents
     * automatically). A Hosted hive pulls only the environment intents its in-cluster console owns; its components still
     * reach it by push. Standalone never enrols, so it takes no intents.
     */
    public static readonly IntentCarrying: readonly HiveLevel[] = HiveLevels.Enrolling
}
