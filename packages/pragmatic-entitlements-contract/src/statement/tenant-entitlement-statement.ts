import { JsonFields } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ClientKinds } from '../client/client-kind.js'
import { EntitlementStatement } from './entitlement-statement.js'
import type { EntitlementStatementJson, StatementOptions } from './entitlement-statement.js'
import { EntitlementScope } from '../entitlement/entitled-operation.js'

/** What a tenant-scope statement says, before it is checked: a tenant and its plan on top of the common fields. */
export interface TenantStatementOptions extends StatementOptions
{
    TenantId: string
    PlanId: string
}

/** The wire form of a tenant-scope statement. */
export interface TenantEntitlementStatementJson extends EntitlementStatementJson
{
    TenantId: string
    PlanId: string
}

/**
 * What the clients ledger states about one tenant of a client: its plan, its state (active, or suspended by its own
 * hold or — by cascade in the console — its client's), and its `hives`/`verified-domains` budget. Gates `enrol-hive`
 * and `verify-email-domain`. It names the owning `ClientId` and the client's customer admins.
 */
export class TenantEntitlementStatement extends EntitlementStatement
{
    private static readonly TenantIdField = 'TenantId'
    private static readonly PlanIdField = 'PlanId'
    private static readonly Members: readonly string[] = [...EntitlementStatement.CommonMembers, TenantEntitlementStatement.TenantIdField, TenantEntitlementStatement.PlanIdField]

    private constructor(common: StatementOptions, public readonly TenantId: string, public readonly PlanId: string)
    {
        super(common.ClientId, common.ClientKind, common.ClientName, common.Admins, common.Limits, common.State, common.Version, common.IssuedAt)
    }

    public get Scope(): EntitlementScope
    {
        return EntitlementScope.Tenant
    }

    public get Subject(): string
    {
        return EntitlementStatement.SubjectOf(EntitlementScope.Tenant, this.TenantId)
    }

    /** A checked tenant-scope statement (the same rules as Parse). */
    public static Create(options: TenantStatementOptions): TenantEntitlementStatement
    {
        return TenantEntitlementStatement.Parse({
            Schema: EntitlementStatement.Schema,
            Scope: EntitlementScope.Tenant,
            ClientId: options.ClientId,
            TenantId: options.TenantId,
            ClientKind: options.ClientKind,
            ClientName: options.ClientName,
            Admins: options.Admins.map(admin => admin.ToJson()),
            PlanId: options.PlanId,
            Limits: options.Limits.ToJson(),
            State: options.State,
            Version: options.Version,
            IssuedAt: options.IssuedAt.toISOString(),
        })
    }

    /** Strict decoding: unknown members, another schema, the wrong scope, or any malformed member is a BadRequestProblem. */
    public static Parse(value: unknown): TenantEntitlementStatement
    {
        const fields = JsonFields.Of(value).OnlyKnown(TenantEntitlementStatement.Members)
        const common = EntitlementStatement.ReadCommon(fields, EntitlementScope.Tenant)
        const tenantId = fields.String(TenantEntitlementStatement.TenantIdField, { Pattern: ClientKinds.IdPattern })
        const planId = fields.String(TenantEntitlementStatement.PlanIdField, { Pattern: ClientKinds.IdPattern })
        return new TenantEntitlementStatement(common, tenantId, planId)
    }

    public ToJson(): TenantEntitlementStatementJson
    {
        return { ...this.CommonJson(), TenantId: this.TenantId, PlanId: this.PlanId }
    }
}
