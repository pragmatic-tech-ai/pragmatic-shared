import { BadRequestProblem, JsonFields } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ClientKind, ClientKinds } from '../client/client-kind.js'
import { CentralLoginSubject } from '../central-login/central-login-subject.js'
import type { CentralLoginSubjectJson } from '../central-login/central-login-subject.js'
import { Entitlement, EntitlementLimits, EntitlementState } from '../entitlement/entitlement.js'
import { EntitlementScope } from '../entitlement/entitled-operation.js'

/** The wire form of a statement (schema 2; schema 1 still decodes). */
export interface EntitlementStatementJson
{
    Schema: number
    ClientId: string
    /** `null` for a client-scope statement; a tenant id for a tenant-scope statement. */
    TenantId: string | null
    ClientKind: ClientKind
    ClientName: string
    Admins: CentralLoginSubjectJson[]
    /** `null` for a client-scope statement; the tenant's plan for a tenant-scope statement. */
    PlanId: string | null
    Limits: Record<string, number>
    State: EntitlementState
    Version: number
    IssuedAt: string
}

/** What a client-scope statement says, before it is checked: the client's state and its `tenants` cap. */
export interface ClientStatementOptions
{
    ClientId: string
    ClientKind: ClientKind
    ClientName: string
    Admins: readonly CentralLoginSubject[]
    Limits: EntitlementLimits
    State: EntitlementState
    Version: number
    IssuedAt: Date
}

/** What a tenant-scope statement says, before it is checked: the tenant's plan, state and its limit budget. */
export interface TenantStatementOptions extends ClientStatementOptions
{
    TenantId: string
    PlanId: string
}

/**
 * What the clients ledger states about one commercial scope. A **client-scope** statement (`TenantId === null`)
 * carries the client's state and its client-wide `tenants` cap, and gates `create-tenant`. A **tenant-scope**
 * statement (`TenantId` set) carries one tenant's plan, its state and its `hives`/`verified-domains` budget, and
 * gates `enrol-hive`/`verify-email-domain`; it still names the owning `ClientId` and the client's customer admins,
 * since admins administer the client and all its tenants. Never a price, a payment or an order to act. `Version`
 * grows by at least one with every statement the ledger issues for the scope, so the receiver keeps the newest and
 * ignores the rest; `IssuedAt` says when, for people reading the record.
 */
export class EntitlementStatement
{
    public static readonly Schema = 2
    /** The first schema that carried a `TenantId`; earlier statements are client-scope by construction. */
    private static readonly FirstTenantSchema = 2
    public static readonly MaxAdmins = 50
    private static readonly SchemaField = 'Schema'
    private static readonly ClientIdField = 'ClientId'
    private static readonly TenantIdField = 'TenantId'
    private static readonly ClientKindField = 'ClientKind'
    private static readonly ClientNameField = 'ClientName'
    private static readonly AdminsField = 'Admins'
    private static readonly PlanIdField = 'PlanId'
    private static readonly StateField = 'State'
    private static readonly VersionField = 'Version'
    private static readonly IssuedAtField = 'IssuedAt'
    private static readonly Members = [EntitlementStatement.SchemaField, EntitlementStatement.ClientIdField, EntitlementStatement.TenantIdField, EntitlementStatement.ClientKindField, EntitlementStatement.ClientNameField, EntitlementStatement.AdminsField, EntitlementStatement.PlanIdField, EntitlementLimits.Field, EntitlementStatement.StateField, EntitlementStatement.VersionField, EntitlementStatement.IssuedAtField]
    private static readonly States: readonly EntitlementState[] = Object.values(EntitlementState)
    private static readonly NoAdminMessage = 'body.Admins: at least one customer admin is required'
    private static readonly DuplicateAdminMessage = 'body.Admins: the same subject is listed twice'
    private static readonly TenantPlanMessage = 'body.PlanId: a tenant-scope statement must carry a plan'
    private static readonly SchemaOneTenantMessage = 'body.TenantId: a schema-1 statement cannot name a tenant'

    private constructor(
        public readonly ClientId: string,
        public readonly TenantId: string | null,
        public readonly ClientKind: ClientKind,
        public readonly ClientName: string,
        public readonly Admins: readonly CentralLoginSubject[],
        public readonly PlanId: string | null,
        public readonly Limits: EntitlementLimits,
        public readonly State: EntitlementState,
        public readonly Version: number,
        public readonly IssuedAt: Date)
    {
    }

    /** A checked client-scope statement (the same rules as Parse). */
    public static CreateClient(options: ClientStatementOptions): EntitlementStatement
    {
        return EntitlementStatement.Parse(EntitlementStatement.Body(options, null, null))
    }

    /** A checked tenant-scope statement (the same rules as Parse). */
    public static CreateTenant(options: TenantStatementOptions): EntitlementStatement
    {
        return EntitlementStatement.Parse(EntitlementStatement.Body(options, options.TenantId, options.PlanId))
    }

    private static Body(options: ClientStatementOptions, tenantId: string | null, planId: string | null): EntitlementStatementJson
    {
        return {
            Schema: EntitlementStatement.Schema,
            ClientId: options.ClientId,
            TenantId: tenantId,
            ClientKind: options.ClientKind,
            ClientName: options.ClientName,
            Admins: options.Admins.map(admin => admin.ToJson()),
            PlanId: planId,
            Limits: options.Limits.ToJson(),
            State: options.State,
            Version: options.Version,
            IssuedAt: options.IssuedAt.toISOString(),
        }
    }

    /** Strict decoding: unknown members, another schema, or any malformed member is a BadRequestProblem. */
    public static Parse(value: unknown): EntitlementStatement
    {
        const S = EntitlementStatement
        const fields = JsonFields.Of(value).OnlyKnown(S.Members)
        const schema = fields.Integer(S.SchemaField, { Min: 1, Max: S.Schema })
        const admins = fields.Array(S.AdminsField, S.MaxAdmins, (entry, path) => CentralLoginSubject.Parse(entry, path))
        if (admins.length === 0)
        {
            throw new BadRequestProblem(S.NoAdminMessage)
        }
        if (new Set(admins.map(admin => admin.Key)).size !== admins.length)
        {
            throw new BadRequestProblem(S.DuplicateAdminMessage)
        }
        const tenantId = fields.NullableString(S.TenantIdField, { Pattern: ClientKinds.IdPattern })
        if (schema < S.FirstTenantSchema && tenantId !== null)
        {
            throw new BadRequestProblem(S.SchemaOneTenantMessage)
        }
        const planId = fields.NullableString(S.PlanIdField, { Pattern: ClientKinds.IdPattern })
        if (tenantId !== null && planId === null)
        {
            throw new BadRequestProblem(S.TenantPlanMessage)
        }
        return new EntitlementStatement(
            fields.String(S.ClientIdField, { Pattern: ClientKinds.IdPattern }),
            tenantId,
            fields.Enum(S.ClientKindField, ClientKinds.All),
            fields.String(S.ClientNameField, { Max: ClientKinds.MaxNameLength }),
            admins,
            planId,
            EntitlementLimits.Read(fields),
            fields.Enum(S.StateField, S.States),
            fields.Integer(S.VersionField, { Min: 1 }),
            fields.Timestamp(S.IssuedAtField))
    }

    /** Which commercial scope this statement speaks for. */
    public get Scope(): EntitlementScope
    {
        return this.TenantId === null ? EntitlementScope.Client : EntitlementScope.Tenant
    }

    public get Entitlement(): Entitlement
    {
        return new Entitlement(this.State, this.Limits)
    }

    /** Whether `subject` is one of the client's customer admins. */
    public IsAdmin(subject: CentralLoginSubject): boolean
    {
        return this.Admins.some(admin => admin.Same(subject))
    }

    public ToJson(): EntitlementStatementJson
    {
        return {
            Schema: EntitlementStatement.Schema,
            ClientId: this.ClientId,
            TenantId: this.TenantId,
            ClientKind: this.ClientKind,
            ClientName: this.ClientName,
            Admins: this.Admins.map(admin => admin.ToJson()),
            PlanId: this.PlanId,
            Limits: this.Limits.ToJson(),
            State: this.State,
            Version: this.Version,
            IssuedAt: this.IssuedAt.toISOString(),
        }
    }
}
