import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { BadRequestProblem } from '@pragmatic-tech-ai/pragmatic-app-host'
import { EntitlementStatement } from '../statement/entitlement-statement.js'
import { ClientKind } from '../client/client-kind.js'
import { EntitlementLimits, EntitlementState } from '../entitlement/entitlement.js'
import { EntitlementScope } from '../entitlement/entitled-operation.js'
import { CentralLoginSubject } from '../central-login/central-login-subject.js'
import { Samples } from './support/samples.js'

class Refused
{
    public static Of(json: Record<string, unknown>): void
    {
        assert.throws(() => EntitlementStatement.Parse(json), (err: unknown) => err instanceof BadRequestProblem && err.Code === 'invalid-request')
    }
}

describe('EntitlementStatement', () =>
{
    it('decodes a schema-2 client-scope statement and encodes it back unchanged', () =>
    {
        const json = Samples.Json()
        const statement = EntitlementStatement.Parse(json)
        assert.equal(statement.Scope, EntitlementScope.Client)
        assert.equal(statement.ClientId, 'acme')
        assert.equal(statement.TenantId, null)
        assert.equal(statement.PlanId, null)
        assert.equal(statement.ClientKind, ClientKind.Organisation)
        assert.equal(statement.State, EntitlementState.Active)
        assert.equal(statement.Version, 7)
        assert.equal(statement.Limits.Get('tenants'), 3)
        assert.equal(statement.IssuedAt.toISOString(), '2026-11-20T10:00:00.000Z')
        assert.deepEqual(statement.ToJson(), json)
    })

    it('decodes a schema-2 tenant-scope statement and encodes it back unchanged', () =>
    {
        const json = Samples.TenantJson()
        const statement = EntitlementStatement.Parse(json)
        assert.equal(statement.Scope, EntitlementScope.Tenant)
        assert.equal(statement.ClientId, 'acme')
        assert.equal(statement.TenantId, 'acme-eu')
        assert.equal(statement.PlanId, 'team')
        assert.equal(statement.Limits.Get('hives'), 3)
        assert.equal(statement.Limits.Get('verified-domains'), 5)
        assert.deepEqual(statement.ToJson(), json)
    })

    it('still decodes a legacy schema-1 statement, as a client scope upgraded to the current wire form', () =>
    {
        const statement = EntitlementStatement.Parse(Samples.SchemaOneJson())
        assert.equal(statement.Scope, EntitlementScope.Client)
        assert.equal(statement.TenantId, null)
        assert.equal(statement.PlanId, 'team')
        assert.equal(statement.Limits.Get('hives'), 3)
        assert.equal(statement.Version, 7)
        assert.deepEqual(statement.ToJson(), { ...Samples.SchemaOneJson(), Schema: EntitlementStatement.Schema, TenantId: null })
    })

    it('builds each scope through the same rules', () =>
    {
        const client = EntitlementStatement.CreateClient({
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
        assert.equal(client.TenantId, null)
        assert.equal(client.PlanId, null)
        assert.deepEqual(EntitlementStatement.Parse(JSON.parse(JSON.stringify(client.ToJson()))).ToJson(), client.ToJson())

        const tenant = EntitlementStatement.CreateTenant({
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
        assert.deepEqual(EntitlementStatement.Parse(JSON.parse(JSON.stringify(tenant.ToJson()))).ToJson(), tenant.ToJson())
    })

    it('carries a person client the same way as an organisation', () =>
    {
        assert.equal(EntitlementStatement.Parse(Samples.Json({ ClientKind: 'person' })).ClientKind, ClientKind.Person)
    })

    it('knows its customer admins by issuer and subject, not email', () =>
    {
        const statement = EntitlementStatement.Parse(Samples.TenantJson())
        assert.equal(statement.IsAdmin(CentralLoginSubject.Of(Samples.Issuer, 'u1', 'changed@acme.com')), true)
        assert.equal(statement.IsAdmin(Samples.Other), false)
        assert.equal(statement.IsAdmin(CentralLoginSubject.Of('https://other.example', 'u1', 'a@acme.com')), false)
    })

    it('refuses an out-of-range schema, unknown members and every malformed member', () =>
    {
        Refused.Of(Samples.Json({ Schema: 3 }))
        Refused.Of(Samples.Json({ Schema: 0 }))
        Refused.Of({ ...Samples.Json(), Price: 10 })
        Refused.Of(Samples.Json({ ClientId: 'Acme' }))
        Refused.Of(Samples.Json({ ClientId: '-acme' }))
        Refused.Of(Samples.TenantJson({ TenantId: 'Acme-EU' }))
        Refused.Of(Samples.TenantJson({ TenantId: '-eu' }))
        Refused.Of(Samples.Json({ ClientKind: 'robot' }))
        Refused.Of(Samples.Json({ ClientName: '' }))
        Refused.Of(Samples.Json({ Admins: [] }))
        Refused.Of(Samples.Json({ Admins: [Samples.Admin.ToJson(), Samples.Admin.ToJson()] }))
        Refused.Of(Samples.Json({ Admins: [{ ...Samples.Admin.ToJson(), Issuer: 'http://insecure.example' }] }))
        Refused.Of(Samples.Json({ Admins: [{ ...Samples.Admin.ToJson(), Email: 'nope' }] }))
        Refused.Of(Samples.Json({ Admins: [{ ...Samples.Admin.ToJson(), Extra: 1 }] }))
        Refused.Of(Samples.TenantJson({ PlanId: '' }))
        Refused.Of(Samples.Json({ Limits: { tenants: -1 } }))
        Refused.Of(Samples.Json({ Limits: { tenants: 1.5 } }))
        Refused.Of(Samples.Json({ Limits: { Tenants: 1 } }))
        Refused.Of(Samples.Json({ State: 'cancelled' }))
        Refused.Of(Samples.Json({ Version: 0 }))
        Refused.Of(Samples.Json({ Version: '7' }))
        Refused.Of(Samples.Json({ IssuedAt: '2026-11-20' }))
        Refused.Of(Samples.Json({ IssuedAt: '2026-13-45T10:00:00Z' }))
    })

    it('refuses a tenant-scope statement with no plan', () =>
    {
        Refused.Of(Samples.TenantJson({ PlanId: null }))
        Refused.Of({ ...Samples.TenantJson(), PlanId: undefined })
    })

    it('refuses a schema-1 statement that names a tenant', () =>
    {
        Refused.Of(Samples.SchemaOneJson({ TenantId: 'acme-eu' }))
    })

    it('allows a client-scope statement with no plan and a plan with no limits at all', () =>
    {
        assert.equal(EntitlementStatement.Parse(Samples.Json({ PlanId: null })).PlanId, null)
        assert.deepEqual(EntitlementStatement.Parse(Samples.Json({ Limits: {} })).Limits.Names, [])
    })
})
