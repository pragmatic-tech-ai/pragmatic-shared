import { JsonFields } from '@pragmatic-tech-ai/pragmatic-app-host'
import { EntitlementStatement } from './entitlement-statement.js'
import type { EntitlementStatementJson, StatementOptions } from './entitlement-statement.js'
import { EntitlementScope } from '../entitlement/entitled-operation.js'

/**
 * What the clients ledger states about a client as a whole: its state (active, or suspended by a client-level hold)
 * and its client-wide `tenants` cap. Gates `create-tenant`. It carries no tenant and no plan — a tenant's plan and
 * `hives`/`verified-domains` budget live on its own {@link TenantEntitlementStatement}.
 */
export class ClientEntitlementStatement extends EntitlementStatement
{
    private static readonly Members: readonly string[] = EntitlementStatement.CommonMembers

    private constructor(options: StatementOptions)
    {
        super(options.ClientId, options.ClientKind, options.ClientName, options.Admins, options.Limits, options.State, options.Version, options.IssuedAt)
    }

    public get Scope(): EntitlementScope
    {
        return EntitlementScope.Client
    }

    public get Subject(): string
    {
        return EntitlementStatement.SubjectOf(EntitlementScope.Client, this.ClientId)
    }

    /** A checked client-scope statement (the same rules as Parse). */
    public static Create(options: StatementOptions): ClientEntitlementStatement
    {
        return ClientEntitlementStatement.Parse({
            Schema: EntitlementStatement.Schema,
            Scope: EntitlementScope.Client,
            ClientId: options.ClientId,
            ClientKind: options.ClientKind,
            ClientName: options.ClientName,
            Admins: options.Admins.map(admin => admin.ToJson()),
            Limits: options.Limits.ToJson(),
            State: options.State,
            Version: options.Version,
            IssuedAt: options.IssuedAt.toISOString(),
        })
    }

    /** Strict decoding: unknown members, another schema, the wrong scope, or any malformed member is a BadRequestProblem. */
    public static Parse(value: unknown): ClientEntitlementStatement
    {
        const fields = JsonFields.Of(value).OnlyKnown(ClientEntitlementStatement.Members)
        return new ClientEntitlementStatement(EntitlementStatement.ReadCommon(fields, EntitlementScope.Client))
    }

    public ToJson(): EntitlementStatementJson
    {
        return this.CommonJson()
    }
}
