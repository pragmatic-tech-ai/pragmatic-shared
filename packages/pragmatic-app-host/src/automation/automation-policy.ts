import { AutomationCeiling, AutomationLevels } from './automation-ceiling.js'
import type { CatalogueEntry } from './route-catalogue.js'

/** One runtime setting: the level an action is held to for a principal. `Principal` is `*` (everyone) or a client id. */
export interface AutomationSetting
{
    ActionId: string
    Principal: string
    Level: AutomationCeiling
}

/** The runtime automation policy (the "door"): a kill switch, per-action per-principal settings and the lifetimes of
 *  approval tickets and pending requests. A setting can only lower an action below its code-level ceiling: the clamp
 *  happens at read time, so a stored value above the ceiling can never win. */
export class AutomationPolicy
{
    public static readonly StarPrincipal = '*'
    private static readonly SchemaVersion = 1
    private static readonly DefaultTicketLifetimeMs = 86_400_000
    private static readonly DefaultPendingLifetimeMs = 604_800_000
    private static readonly InvalidDocumentMessage = 'Invalid automation policy document'
    private static readonly SchemaKey = 'schema'
    private static readonly EnabledKey = 'enabled'
    private static readonly SettingsKey = 'settings'
    private static readonly ActionKey = 'action'
    private static readonly PrincipalKey = 'principal'
    private static readonly LevelKey = 'level'
    private static readonly TicketLifetimeKey = 'ticketLifetimeMs'
    private static readonly PendingLifetimeKey = 'pendingLifetimeMs'
    private static readonly UpdatedByKey = 'updatedBy'
    private static readonly UpdatedAtKey = 'updatedAt'

    public constructor(
        public readonly Enabled: boolean,
        public readonly Settings: readonly AutomationSetting[],
        public readonly TicketLifetimeMs: number,
        public readonly PendingLifetimeMs: number,
        public readonly UpdatedBy: string | undefined,
        public readonly UpdatedAt: Date | undefined,
    )
    {
    }

    public static Default(): AutomationPolicy
    {
        return new AutomationPolicy(true, [], AutomationPolicy.DefaultTicketLifetimeMs, AutomationPolicy.DefaultPendingLifetimeMs, undefined, undefined)
    }

    /** The level an action is held to for a principal: off when disabled, else the exact-principal setting, else the `*`
     *  setting, else the ceiling — always clamped to the ceiling. */
    public EffectiveLevel(actionId: string, ceiling: AutomationCeiling, principal: string): AutomationCeiling
    {
        if (!this.Enabled)
        {
            return AutomationCeiling.None
        }
        const exact = this.Settings.find(s => s.ActionId === actionId && s.Principal === principal)
        const star = this.Settings.find(s => s.ActionId === actionId && s.Principal === AutomationPolicy.StarPrincipal)
        const setting = exact?.Level ?? star?.Level ?? ceiling
        return AutomationLevels.Min(setting, ceiling)
    }

    public ToJson(): Record<string, unknown>
    {
        const K = AutomationPolicy
        return {
            [K.SchemaKey]: K.SchemaVersion,
            [K.EnabledKey]: this.Enabled,
            [K.SettingsKey]: this.Settings.map(s => ({ [K.ActionKey]: s.ActionId, [K.PrincipalKey]: s.Principal, [K.LevelKey]: s.Level })),
            [K.TicketLifetimeKey]: this.TicketLifetimeMs,
            [K.PendingLifetimeKey]: this.PendingLifetimeMs,
            [K.UpdatedByKey]: this.UpdatedBy ?? null,
            [K.UpdatedAtKey]: this.UpdatedAt === undefined ? null : this.UpdatedAt.toISOString(),
        }
    }

    /** Strict parse of a persisted document; any shape violation throws. */
    public static FromJson(value: unknown): AutomationPolicy
    {
        const K = AutomationPolicy
        const doc = K.AsRecord(value)
        const rawSettings = doc[K.SettingsKey]
        const enabled = doc[K.EnabledKey]
        const ticket = doc[K.TicketLifetimeKey]
        const pending = doc[K.PendingLifetimeKey]
        if (doc[K.SchemaKey] !== K.SchemaVersion || typeof enabled !== 'boolean' || !Array.isArray(rawSettings)
            || typeof ticket !== 'number' || typeof pending !== 'number')
        {
            throw new Error(K.InvalidDocumentMessage)
        }
        const settings = rawSettings.map(raw => K.ParseSetting(raw))
        const updatedBy = doc[K.UpdatedByKey]
        const updatedAt = doc[K.UpdatedAtKey]
        if ((updatedBy !== null && typeof updatedBy !== 'string') || (updatedAt !== null && typeof updatedAt !== 'string'))
        {
            throw new Error(K.InvalidDocumentMessage)
        }
        const at = updatedAt === null ? undefined : new Date(updatedAt)
        if (at !== undefined && Number.isNaN(at.getTime()))
        {
            throw new Error(K.InvalidDocumentMessage)
        }
        return new AutomationPolicy(enabled, settings, ticket, pending, updatedBy === null ? undefined : updatedBy, at)
    }

    private static AsRecord(value: unknown): Record<string, unknown>
    {
        if (typeof value !== 'object' || value === null || Array.isArray(value))
        {
            throw new Error(AutomationPolicy.InvalidDocumentMessage)
        }
        return value as Record<string, unknown>
    }

    private static ParseSetting(raw: unknown): AutomationSetting
    {
        const K = AutomationPolicy
        const s = K.AsRecord(raw)
        const action = s[K.ActionKey]
        const principal = s[K.PrincipalKey]
        const level = AutomationLevels.Parse(s[K.LevelKey])
        if (typeof action !== 'string' || typeof principal !== 'string' || level === undefined)
        {
            throw new Error(K.InvalidDocumentMessage)
        }
        return { ActionId: action, Principal: principal, Level: level }
    }
}

/** The rules a policy must satisfy to be saved, checked against the live catalogue. Reports every violation found. */
export class AutomationPolicyRules
{
    private static readonly PrincipalShape = /^[a-z0-9][a-z0-9-]{0,62}$/
    private static readonly PairSeparator = '/'
    private static readonly MinTicketLifetimeMs = 300_000
    private static readonly MaxTicketLifetimeMs = 604_800_000
    private static readonly MinPendingLifetimeMs = 3_600_000
    private static readonly MaxPendingLifetimeMs = 2_592_000_000
    private static readonly UnknownActionMessage = 'Unknown action id: '
    private static readonly ExceedsCeilingMessage = 'Setting exceeds the action ceiling: '
    private static readonly BadPrincipalMessage = 'Principal is not * or a client id: '
    private static readonly DuplicateMessage = 'Duplicate setting for action/principal: '
    private static readonly TicketLifetimeMessage = 'Ticket lifetime is out of range: '
    private static readonly PendingLifetimeMessage = 'Pending lifetime is out of range: '

    public static Validate(policy: AutomationPolicy, catalogue: readonly CatalogueEntry[]): readonly string[]
    {
        const K = AutomationPolicyRules
        const errors: string[] = []
        const seen = new Set<string>()
        for (const setting of policy.Settings)
        {
            const entry = catalogue.find(e => e.ActionId === setting.ActionId)
            if (entry === undefined)
            {
                errors.push(K.UnknownActionMessage + setting.ActionId)
            }
            else if (AutomationLevels.Rank(setting.Level) > AutomationLevels.Rank(entry.Ceiling))
            {
                errors.push(K.ExceedsCeilingMessage + setting.ActionId)
            }
            if (setting.Principal !== AutomationPolicy.StarPrincipal && !K.PrincipalShape.test(setting.Principal))
            {
                errors.push(K.BadPrincipalMessage + setting.Principal)
            }
            const pair = setting.ActionId + K.PairSeparator + setting.Principal
            if (seen.has(pair))
            {
                errors.push(K.DuplicateMessage + pair)
            }
            seen.add(pair)
        }
        if (!K.InRange(policy.TicketLifetimeMs, K.MinTicketLifetimeMs, K.MaxTicketLifetimeMs))
        {
            errors.push(K.TicketLifetimeMessage + policy.TicketLifetimeMs)
        }
        if (!K.InRange(policy.PendingLifetimeMs, K.MinPendingLifetimeMs, K.MaxPendingLifetimeMs))
        {
            errors.push(K.PendingLifetimeMessage + policy.PendingLifetimeMs)
        }
        return errors
    }

    /** True for an integer within the inclusive bounds; NaN and fractions are out of range. */
    private static InRange(value: number, min: number, max: number): boolean
    {
        return Number.isInteger(value) && value >= min && value <= max
    }
}
