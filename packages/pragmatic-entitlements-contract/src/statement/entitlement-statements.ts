import { JsonFields } from '@pragmatic-tech-ai/pragmatic-app-host'
import { EntitlementScope } from '../entitlement/entitled-operation.js'
import { EntitlementStatement } from './entitlement-statement.js'
import { ClientEntitlementStatement } from './client-entitlement-statement.js'
import { TenantEntitlementStatement } from './tenant-entitlement-statement.js'

/**
 * Decodes a statement of either scope. It reads the `Scope` discriminator, then hands the body to the matching type's
 * strict codec, so the receiver has one entry point whatever the ledger sent.
 */
export class EntitlementStatements
{
    private static readonly ScopeField = 'Scope'
    private static readonly Scopes: readonly EntitlementScope[] = Object.values(EntitlementScope)

    /** Strict decoding into the concrete type the `Scope` names (a BadRequestProblem for anything malformed). */
    public static Parse(value: unknown): EntitlementStatement
    {
        const scope = JsonFields.Of(value).Enum(EntitlementStatements.ScopeField, EntitlementStatements.Scopes)
        return scope === EntitlementScope.Tenant ? TenantEntitlementStatement.Parse(value) : ClientEntitlementStatement.Parse(value)
    }
}
