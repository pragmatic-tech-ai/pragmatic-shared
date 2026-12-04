import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import type { IncomingMessage } from 'node:http'
import { SessionGate } from '../session-gate.js'
import { SessionStore } from '../session-store.js'
import { InMemorySessionRepository } from '../session-repository.js'
import { SessionCookie } from '../session-cookie.js'
import { SessionClaims } from '../session-claims.js'
import { SessionPolicy } from '../session-policy.js'
import { SessionRecord } from '../session-record.js'
import type { IServiceTokenAuthenticator } from '../service-token-authenticator.js'

class Fixture
{
    private static readonly Epoch = new Date(0)

    public static Request(cookie: string | undefined): IncomingMessage
    {
        return { headers: cookie === undefined ? {} : { cookie } } as unknown as IncomingMessage
    }

    public static ServiceRecord(): SessionRecord
    {
        return new SessionRecord('svc', 'agent:coordinator', SessionClaims.Empty, Fixture.Epoch, Fixture.Epoch, Fixture.Epoch, new SessionPolicy(60_000))
    }
}

class FakeAuthenticator implements IServiceTokenAuthenticator
{
    public constructor(private readonly record: SessionRecord | null)
    {
    }

    public async Authenticate(): Promise<SessionRecord | null>
    {
        return this.record
    }
}

describe('SessionGate service-token seam', () =>
{
    test('Current returns the authenticator session, taking precedence over the cookie', async () =>
    {
        const store = new SessionStore(new InMemorySessionRepository(), new SessionPolicy(60_000))
        const cookie = new SessionCookie({ Name: 'app_session', Secure: false })
        const issued = await store.Issue('alice', SessionClaims.From({ roles: ['r'] }))
        const gate = new SessionGate(store, cookie, undefined, new FakeAuthenticator(Fixture.ServiceRecord()))
        const current = await gate.Current(Fixture.Request('app_session=' + issued.Token))
        assert.equal(current?.Subject, 'agent:coordinator')
    })

    test('Current falls through to the cookie path when the authenticator returns null', async () =>
    {
        const store = new SessionStore(new InMemorySessionRepository(), new SessionPolicy(60_000))
        const cookie = new SessionCookie({ Name: 'app_session', Secure: false })
        const issued = await store.Issue('alice', SessionClaims.From({ roles: ['r'] }))
        const gate = new SessionGate(store, cookie, undefined, new FakeAuthenticator(null))
        assert.equal((await gate.Current(Fixture.Request('app_session=' + issued.Token)))?.Subject, 'alice')
        assert.equal(await gate.Current(Fixture.Request(undefined)), null)
    })

    test('with no authenticator the gate behaves exactly as today', async () =>
    {
        const store = new SessionStore(new InMemorySessionRepository(), new SessionPolicy(60_000))
        const cookie = new SessionCookie({ Name: 'app_session', Secure: false })
        const issued = await store.Issue('alice', SessionClaims.From({ roles: ['r'] }))
        const gate = new SessionGate(store, cookie)
        assert.equal((await gate.Current(Fixture.Request('app_session=' + issued.Token)))?.Subject, 'alice')
        assert.equal(await gate.Current(Fixture.Request(undefined)), null)
    })
})
