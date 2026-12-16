import { CentralLoginSubject } from '../../central-login/central-login-subject.js'
import { ClientKind } from '../../client/client-kind.js'
import { EntitlementLimits, EntitlementState } from '../../entitlement/entitlement.js'
import { EntitlementStatement } from '../../statement/entitlement-statement.js'
import type { EntitlementStatementJson } from '../../statement/entitlement-statement.js'

/** Sample statements and subjects, in both entitlement scopes and the legacy schema-1 form. */
export class Samples
{
    public static readonly Issuer = 'https://securetoken.google.com/pragmatic-identity'
    public static readonly Admin = CentralLoginSubject.Of(Samples.Issuer, 'u1', 'a@acme.com')
    public static readonly Other = CentralLoginSubject.Of(Samples.Issuer, 'u2', 'b@acme.com')

    /** A schema-2 client-scope statement body (no tenant, no plan; the `tenants` cap). */
    public static Json(overrides: Partial<Record<keyof EntitlementStatementJson, unknown>> = {}): Record<string, unknown>
    {
        return {
            Schema: 2,
            ClientId: 'acme',
            TenantId: null,
            ClientKind: 'organisation',
            ClientName: 'Acme Ltd',
            Admins: [Samples.Admin.ToJson()],
            PlanId: null,
            Limits: { 'tenants': 3 },
            State: 'active',
            Version: 7,
            IssuedAt: '2026-11-20T10:00:00.000Z',
            ...overrides,
        }
    }

    /** A schema-2 tenant-scope statement body (a tenant, its plan and its `hives`/`verified-domains` budget). */
    public static TenantJson(overrides: Partial<Record<keyof EntitlementStatementJson, unknown>> = {}): Record<string, unknown>
    {
        return {
            Schema: 2,
            ClientId: 'acme',
            TenantId: 'acme-eu',
            ClientKind: 'organisation',
            ClientName: 'Acme Ltd',
            Admins: [Samples.Admin.ToJson()],
            PlanId: 'team',
            Limits: { 'hives': 3, 'verified-domains': 5 },
            State: 'active',
            Version: 4,
            IssuedAt: '2026-11-20T10:00:00.000Z',
            ...overrides,
        }
    }

    /** A legacy schema-1 statement body (one client-keyed statement carrying plan and every limit). */
    public static SchemaOneJson(overrides: Partial<Record<keyof EntitlementStatementJson, unknown>> = {}): Record<string, unknown>
    {
        return {
            Schema: 1,
            ClientId: 'acme',
            ClientKind: 'organisation',
            ClientName: 'Acme Ltd',
            Admins: [Samples.Admin.ToJson()],
            PlanId: 'team',
            Limits: { 'tenants': 1, 'hives': 3, 'verified-domains': 5 },
            State: 'active',
            Version: 7,
            IssuedAt: '2026-11-20T10:00:00.000Z',
            ...overrides,
        }
    }

    /** A checked client-scope statement (used where only the version/client matter, e.g. transport dedup). */
    public static Statement(version: number, clientId = 'acme', state = EntitlementState.Active): EntitlementStatement
    {
        return EntitlementStatement.CreateClient({
            ClientId: clientId,
            ClientKind: ClientKind.Organisation,
            ClientName: 'Acme Ltd',
            Admins: [Samples.Admin],
            Limits: EntitlementLimits.Of({ tenants: 3 }),
            State: state,
            Version: version,
            IssuedAt: new Date('2026-11-20T10:00:00.000Z'),
        })
    }
}
