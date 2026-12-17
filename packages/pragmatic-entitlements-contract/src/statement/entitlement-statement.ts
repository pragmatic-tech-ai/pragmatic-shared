import { BadRequestProblem, JsonFields } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ClientKind, ClientKinds } from '../client/client-kind.js'
import { CentralLoginSubject } from '../central-login/central-login-subject.js'
import type { CentralLoginSubjectJson } from '../central-login/central-login-subject.js'
import { Entitlement, EntitlementLimits, EntitlementState } from '../entitlement/entitlement.js'
import { EntitlementScope } from '../entitlement/entitled-operation.js'

/** The wire form shared by every statement (schema 2). A tenant-scope statement adds `TenantId` and `PlanId`. */
export interface EntitlementStatementJson
{
    Schema: number
    Scope: EntitlementScope
    ClientId: string
    ClientKind: ClientKind
    ClientName: string
    Admins: CentralLoginSubjectJson[]
    Limits: Record<string, number>
    State: EntitlementState
    Version: number
    IssuedAt: string
}

/** The fields every statement carries, before it is checked: client identity, admins, named limits and state. */
export interface StatementOptions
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

/**
 * What the clients ledger states about one commercial scope. It is one of two concrete types, told apart by the
 * `Scope` discriminator and each with its own strict codec: {@link ClientEntitlementStatement} (the client as a whole
 * — its state and its client-wide `tenants` cap) and {@link TenantEntitlementStatement} (one tenant — its plan, state
 * and `hives`/`verified-domains` budget). Both name the owning client and its customer admins, since admins
 * administer the client and all its tenants. Never a price, a payment or an order to act. `Version` grows by at least
 * one with every statement the ledger issues for the same {@link Subject}, so the receiver keeps the newest and
 * ignores the rest; `IssuedAt` says when, for people reading the record. Decode with {@link EntitlementStatements}.
 */
export abstract class EntitlementStatement
{
    public static readonly Schema = 2
    public static readonly MaxAdmins = 50
    protected static readonly SchemaField = 'Schema'
    protected static readonly ScopeField = 'Scope'
    protected static readonly ClientIdField = 'ClientId'
    protected static readonly ClientKindField = 'ClientKind'
    protected static readonly ClientNameField = 'ClientName'
    protected static readonly AdminsField = 'Admins'
    protected static readonly StateField = 'State'
    protected static readonly VersionField = 'Version'
    protected static readonly IssuedAtField = 'IssuedAt'
    /** The members common to both scopes; a concrete type appends its own (a tenant adds `TenantId` and `PlanId`). */
    protected static readonly CommonMembers: readonly string[] = [EntitlementStatement.SchemaField, EntitlementStatement.ScopeField, EntitlementStatement.ClientIdField, EntitlementStatement.ClientKindField, EntitlementStatement.ClientNameField, EntitlementStatement.AdminsField, EntitlementLimits.Field, EntitlementStatement.StateField, EntitlementStatement.VersionField, EntitlementStatement.IssuedAtField]
    private static readonly Scopes: readonly EntitlementScope[] = Object.values(EntitlementScope)
    private static readonly States: readonly EntitlementState[] = Object.values(EntitlementState)
    private static readonly NoAdminMessage = 'body.Admins: at least one customer admin is required'
    private static readonly DuplicateAdminMessage = 'body.Admins: the same subject is listed twice'
    private static readonly ScopeMismatchMessage = 'body.Scope: does not match the statement type'
    private static readonly SubjectSeparator = ':'

    protected constructor(
        public readonly ClientId: string,
        public readonly ClientKind: ClientKind,
        public readonly ClientName: string,
        public readonly Admins: readonly CentralLoginSubject[],
        public readonly Limits: EntitlementLimits,
        public readonly State: EntitlementState,
        public readonly Version: number,
        public readonly IssuedAt: Date)
    {
    }

    /** Which commercial scope this statement speaks for. */
    public abstract get Scope(): EntitlementScope

    /**
     * The identity whose version sequence this statement belongs to — the client for a client-scope statement, the
     * tenant for a tenant-scope one. Namespaced by scope, so a client and a tenant never share a sequence. The
     * receiver keeps the newest statement per subject.
     */
    public abstract get Subject(): string

    public abstract ToJson(): EntitlementStatementJson

    /** The state and limits the console checks before a gated operation of this scope. */
    public get Entitlement(): Entitlement
    {
        return new Entitlement(this.State, this.Limits)
    }

    /** Whether `subject` is one of the client's customer admins. */
    public IsAdmin(subject: CentralLoginSubject): boolean
    {
        return this.Admins.some(admin => admin.Same(subject))
    }

    /** `scope:id` — the value a concrete type returns from {@link Subject}. */
    protected static SubjectOf(scope: EntitlementScope, id: string): string
    {
        return scope + EntitlementStatement.SubjectSeparator + id
    }

    /** The common members of a body already restricted to its known members; also checks schema and scope. */
    protected static ReadCommon(fields: JsonFields, scope: EntitlementScope): StatementOptions
    {
        const S = EntitlementStatement
        fields.Integer(S.SchemaField, { Min: S.Schema, Max: S.Schema })
        if (fields.Enum(S.ScopeField, S.Scopes) !== scope)
        {
            throw new BadRequestProblem(S.ScopeMismatchMessage)
        }
        const admins = fields.Array(S.AdminsField, S.MaxAdmins, (entry, path) => CentralLoginSubject.Parse(entry, path))
        if (admins.length === 0)
        {
            throw new BadRequestProblem(S.NoAdminMessage)
        }
        if (new Set(admins.map(admin => admin.Key)).size !== admins.length)
        {
            throw new BadRequestProblem(S.DuplicateAdminMessage)
        }
        return {
            ClientId: fields.String(S.ClientIdField, { Pattern: ClientKinds.IdPattern }),
            ClientKind: fields.Enum(S.ClientKindField, ClientKinds.All),
            ClientName: fields.String(S.ClientNameField, { Max: ClientKinds.MaxNameLength }),
            Admins: admins,
            Limits: EntitlementLimits.Read(fields),
            State: fields.Enum(S.StateField, S.States),
            Version: fields.Integer(S.VersionField, { Min: 1 }),
            IssuedAt: fields.Timestamp(S.IssuedAtField),
        }
    }

    /** The common members as a body (a concrete type adds its own on top of this). */
    protected CommonJson(): EntitlementStatementJson
    {
        return {
            Schema: EntitlementStatement.Schema,
            Scope: this.Scope,
            ClientId: this.ClientId,
            ClientKind: this.ClientKind,
            ClientName: this.ClientName,
            Admins: this.Admins.map(admin => admin.ToJson()),
            Limits: this.Limits.ToJson(),
            State: this.State,
            Version: this.Version,
            IssuedAt: this.IssuedAt.toISOString(),
        }
    }
}
