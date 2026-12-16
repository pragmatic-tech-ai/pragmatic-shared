/**
 * Which entity a limit is counted against and an operation is gated against. A client may own many tenants: the
 * `tenants` cap belongs to the client as a whole, while each tenant's plan carries its own `hives`/`verified-domains`
 * budget.
 */
export enum EntitlementScope
{
    /** The client as a whole: its account state and its `tenants` cap. */
    Client = 'client',
    /** One tenant of a client: its plan, its own state, its `hives`/`verified-domains` budget. */
    Tenant = 'tenant',
}

/** The named limits a plan may carry. Other names are allowed on the wire (a newer ledger), but gate nothing here. */
export enum EntitlementLimit
{
    Tenants = 'tenants',
    Hives = 'hives',
    VerifiedDomains = 'verified-domains',
}

/** The customer operations an entitlement gates. Reads and leaving are never gated (only "admin of the client"). */
export enum EntitledOperation
{
    CreateTenant = 'create-tenant',
    EnrolHive = 'enrol-hive',
    VerifyEmailDomain = 'verify-email-domain',
}

/** Which limit each gated operation consumes, and the scope each limit and operation is decided against. */
export class EntitledOperations
{
    public static readonly All: readonly EntitledOperation[] = Object.values(EntitledOperation)
    private static readonly Limits: ReadonlyMap<EntitledOperation, EntitlementLimit> = new Map([
        [EntitledOperation.CreateTenant, EntitlementLimit.Tenants],
        [EntitledOperation.EnrolHive, EntitlementLimit.Hives],
        [EntitledOperation.VerifyEmailDomain, EntitlementLimit.VerifiedDomains],
    ])
    private static readonly LimitScopes: ReadonlyMap<EntitlementLimit, EntitlementScope> = new Map([
        [EntitlementLimit.Tenants, EntitlementScope.Client],
        [EntitlementLimit.Hives, EntitlementScope.Tenant],
        [EntitlementLimit.VerifiedDomains, EntitlementScope.Tenant],
    ])

    public static LimitOf(operation: EntitledOperation): EntitlementLimit
    {
        return EntitledOperations.Limits.get(operation) as EntitlementLimit
    }

    /** The scope a limit is counted against: `tenants` is client-wide, `hives`/`verified-domains` are per tenant. */
    public static ScopeOfLimit(limit: EntitlementLimit): EntitlementScope
    {
        return EntitledOperations.LimitScopes.get(limit) as EntitlementScope
    }

    /** The scope an operation is gated against: the scope of the limit it consumes. */
    public static ScopeOf(operation: EntitledOperation): EntitlementScope
    {
        return EntitledOperations.ScopeOfLimit(EntitledOperations.LimitOf(operation))
    }
}
