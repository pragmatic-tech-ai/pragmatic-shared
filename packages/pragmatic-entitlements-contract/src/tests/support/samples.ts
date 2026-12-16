import { CentralLoginSubject } from '../../central-login/central-login-subject.js'
import { ClientKind } from '../../client/client-kind.js'
import { EntitlementLimits, EntitlementState } from '../../entitlement/entitlement.js'
import { ClientEntitlementStatement } from '../../statement/client-entitlement-statement.js'
import { TenantEntitlementStatement } from '../../statement/tenant-entitlement-statement.js'
import type { EntitlementStatementJson, TenantEntitlementStatementJson } from '../../statement/entitlement-statement.js'

/** Sample statements and subjects, in both entitlement scopes. */
export class Samples
{
    public static readonly Issuer = 'https://securetoken.google.com/pragmatic-identity'
    public static readonly Admin = CentralLoginSubject.Of(Samples.Issuer, 'u1', 'a@acme.com')
    public static readonly Other = CentralLoginSubject.Of(Samples.Issuer, 'u2', 'b@acme.com')

    /** A client-scope statement body (no tenant, no plan; the `tenants` cap). */
    public static Json(overrides: Partial<Record<keyof EntitlementStatementJson, unknown>> = {}): Record<string, unknown>
    {
        return {
            Schema: 2,
            Scope: 'client',
            ClientId: 'acme',
            ClientKind: 'organisation',
            ClientName: 'Acme Ltd',
            Admins: [Samples.Admin.ToJson()],
            Limits: { 'tenants': 3 },
            State: 'active',
            Version: 7,
            IssuedAt: '2026-11-20T10:00:00.000Z',
            ...overrides,
        }
    }

    /** A tenant-scope statement body (a tenant, its plan and its `hives`/`verified-domains` budget). */
    public static TenantJson(overrides: Partial<Record<keyof TenantEntitlementStatementJson, unknown>> = {}): Record<string, unknown>
    {
        return {
            Schema: 2,
            Scope: 'tenant',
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

    /** A checked client-scope statement (used where only the version/subject matter, e.g. transport dedup). */
    public static Statement(version: number, clientId = 'acme', state = EntitlementState.Active): ClientEntitlementStatement
    {
        return ClientEntitlementStatement.Create({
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

    /** A checked tenant-scope statement (for transport cases that need a tenant subject). */
    public static TenantStatement(version: number, tenantId = 'acme-eu', state = EntitlementState.Active): TenantEntitlementStatement
    {
        return TenantEntitlementStatement.Create({
            ClientId: 'acme',
            TenantId: tenantId,
            ClientKind: ClientKind.Organisation,
            ClientName: 'Acme Ltd',
            Admins: [Samples.Admin],
            PlanId: 'team',
            Limits: EntitlementLimits.Of({ hives: 3, 'verified-domains': 5 }),
            State: state,
            Version: version,
            IssuedAt: new Date('2026-11-20T10:00:00.000Z'),
        })
    }
}
