import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { BadRequestProblem } from '@pragmatic-tech-ai/pragmatic-app-host'
import { EntitlementStatement } from '../statement/entitlement-statement.js'
import { EntitlementStatements } from '../statement/entitlement-statements.js'
import { ClientEntitlementStatement } from '../statement/client-entitlement-statement.js'
import { TenantEntitlementStatement } from '../statement/tenant-entitlement-statement.js'
import { ClientKind } from '../client/client-kind.js'
import { EntitlementLimits, EntitlementState } from '../entitlement/entitlement.js'
import { EntitlementScope } from '../entitlement/entitled-operation.js'
import { CentralLoginSubject } from '../central-login/central-login-subject.js'
import { Samples } from './support/samples.js'

class Refused
{
    public static Of(json: Record<string, unknown>): void
    {
        assert.throws(() => EntitlementStatements.Parse(json), (err: unknown) => err instanceof BadRequestProblem && err.Code === 'invalid-request')
    }
}

describe('EntitlementStatement', () =>
{
    it('decodes a client-scope statement and encodes it back unchanged', () =>
    {
        const json = Samples.Json()
        const statement = EntitlementStatements.Parse(json)
        assert.ok(statement instanceof ClientEntitlementStatement)
        assert.equal(statement.Scope, EntitlementScope.Client)
        assert.equal(statement.Subject, 'client:acme')
        assert.equal(statement.ClientId, 'acme')
        assert.equal(statement.ClientKind, ClientKind.Organisation)
        assert.equal(statement.State, EntitlementState.Active)
        assert.equal(statement.Version, 7)
        assert.equal(statement.Limits.Get('tenants'), 3)
        assert.equal(statement.IssuedAt.toISOString(), '2026-11-20T10:00:00.000Z')
        assert.deepEqual(statement.ToJson(), json)
    })

    it('decodes a tenant-scope statement and encodes it back unchanged', () =>
    {
        const json = Samples.TenantJson()
        const statement = EntitlementStatements.Parse(json)
        assert.ok(statement instanceof TenantEntitlementStatement)
        assert.equal(statement.Scope, EntitlementScope.Tenant)
        assert.equal(statement.Subject, 'tenant:acme-eu')
        assert.equal(statement.ClientId, 'acme')
        assert.equal(statement.TenantId, 'acme-eu')
        assert.equal(statement.PlanId, 'team')
        assert.equal(statement.Limits.Get('hives'), 3)
        assert.equal(statement.Limits.Get('verified-domains'), 5)
        assert.deepEqual(statement.ToJson(), json)
    })

    it('builds each scope through the same rules', () =>
    {
        const client = ClientEntitlementStatement.Create({
            ClientId: 'acme',
            ClientKind: ClientKind.Organisation,
            ClientName: 'Acme Ltd',
            Admins: [Samples.Admin],
            Limits: EntitlementLimits.Of({ tenants: 3 }),
            State: EntitlementState.Active,
            Version: 1,
            IssuedAt: new Date('2026-11-20T10:00:00.000Z'),
        })
        assert.equal(client.Scope, EntitlementScope.Client)
        assert.deepEqual(EntitlementStatements.Parse(JSON.parse(JSON.stringify(client.ToJson()))).ToJson(), client.ToJson())

        const tenant = TenantEntitlementStatement.Create({
            ClientId: 'acme',
            TenantId: 'acme-eu',
            ClientKind: ClientKind.Organisation,
            ClientName: 'Acme Ltd',
            Admins: [Samples.Admin],
            PlanId: 'team',
            Limits: EntitlementLimits.Of({ hives: 3 }),
            State: EntitlementState.Active,
            Version: 1,
            IssuedAt: new Date('2026-11-20T10:00:00.000Z'),
        })
        assert.equal(tenant.Scope, EntitlementScope.Tenant)
        assert.equal(tenant.TenantId, 'acme-eu')
        assert.deepEqual(EntitlementStatements.Parse(JSON.parse(JSON.stringify(tenant.ToJson()))).ToJson(), tenant.ToJson())
    })

    it('both scopes share one base type, kept apart by subject', () =>
    {
        const client: EntitlementStatement = Samples.Statement(1)
        const tenant: EntitlementStatement = Samples.TenantStatement(1)
        assert.equal(client.Subject, 'client:acme')
        assert.equal(tenant.Subject, 'tenant:acme-eu')
        assert.notEqual(client.Subject, tenant.Subject)
    })

    it('carries a person client the same way as an organisation', () =>
    {
        assert.equal(EntitlementStatements.Parse(Samples.Json({ ClientKind: 'person' })).ClientKind, ClientKind.Person)
    })

    it('knows its customer admins by issuer and subject, not email', () =>
    {
        const statement = EntitlementStatements.Parse(Samples.TenantJson())
        assert.equal(statement.IsAdmin(CentralLoginSubject.Of(Samples.Issuer, 'u1', 'changed@acme.com')), true)
        assert.equal(statement.IsAdmin(Samples.Other), false)
        assert.equal(statement.IsAdmin(CentralLoginSubject.Of('https://other.example', 'u1', 'a@acme.com')), false)
    })

    it('refuses a bad scope, a cross-scope member, unknown members and every malformed member', () =>
    {
        Refused.Of(Samples.Json({ Scope: 'robot' }))
        Refused.Of(Samples.Json({ Scope: 'tenant' }))
        Refused.Of(Samples.Json({ PlanId: 'team' }))
        Refused.Of(Samples.Json({ TenantId: 'acme-eu' }))
        Refused.Of({ ...Samples.Json(), Price: 10 })
        Refused.Of(Samples.Json({ Schema: 3 }))
        Refused.Of(Samples.Json({ Schema: 1 }))
        Refused.Of(Samples.Json({ ClientId: 'Acme' }))
        Refused.Of(Samples.Json({ ClientKind: 'robot' }))
        Refused.Of(Samples.Json({ ClientName: '' }))
        Refused.Of(Samples.Json({ Admins: [] }))
        Refused.Of(Samples.Json({ Admins: [Samples.Admin.ToJson(), Samples.Admin.ToJson()] }))
        Refused.Of(Samples.Json({ Admins: [{ ...Samples.Admin.ToJson(), Email: 'nope' }] }))
        Refused.Of(Samples.Json({ Limits: { tenants: -1 } }))
        Refused.Of(Samples.Json({ Limits: { Tenants: 1 } }))
        Refused.Of(Samples.Json({ State: 'cancelled' }))
        Refused.Of(Samples.Json({ Version: 0 }))
        Refused.Of(Samples.Json({ IssuedAt: '2026-11-20' }))
    })

    it('refuses a tenant statement missing its tenant or plan, or with a malformed tenant id', () =>
    {
        Refused.Of(Samples.TenantJson({ PlanId: undefined }))
        Refused.Of(Samples.TenantJson({ TenantId: undefined }))
        Refused.Of(Samples.TenantJson({ TenantId: 'Acme-EU' }))
    })

    it('refuses a body whose scope does not match the type it is parsed as', () =>
    {
        assert.throws(() => ClientEntitlementStatement.Parse(Samples.Json({ Scope: 'tenant' })), BadRequestProblem)
        assert.throws(() => TenantEntitlementStatement.Parse(Samples.TenantJson({ Scope: 'client' })), BadRequestProblem)
    })

    it('allows a client plan with no limits at all (it entitles nothing)', () =>
    {
        assert.deepEqual(EntitlementStatements.Parse(Samples.Json({ Limits: {} })).Limits.Names, [])
    })
})
