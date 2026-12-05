import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { AutomationPrincipal } from '../automation-principal.js'
import { SessionRecord } from '../../session/session-record.js'
import { SessionClaims } from '../../session/session-claims.js'
import { SessionPolicy } from '../../session/session-policy.js'

class Fixture
{
    private static readonly Epoch = new Date(0)

    public static Session(claims: SessionClaims): SessionRecord
    {
        return new SessionRecord('id', 'agent:coordinator', claims, Fixture.Epoch, Fixture.Epoch, Fixture.Epoch, new SessionPolicy(60_000))
    }
}

describe('AutomationPrincipal', () =>
{
    test('IsService is true for a session whose claims were marked, false for unmarked claims and for null', () =>
    {
        const marked = Fixture.Session(AutomationPrincipal.Mark(SessionClaims.Empty))
        const unmarked = Fixture.Session(SessionClaims.From({ email: ['a@b.c'] }))
        assert.equal(AutomationPrincipal.IsService(marked), true)
        assert.equal(AutomationPrincipal.IsService(unmarked), false)
        assert.equal(AutomationPrincipal.IsService(null), false)
    })

    test('ActorFor prefixes the client id with agent:', () =>
    {
        assert.equal(AutomationPrincipal.ActorFor('coordinator'), 'agent:coordinator')
    })

    test('Mark sets exactly pragmatic_principal: [service] and leaves other claims intact', () =>
    {
        const marked = AutomationPrincipal.Mark(SessionClaims.From({ app_roles: ['operator.full'], email: ['a@b.c'] }))
        assert.deepEqual(marked.Values('pragmatic_principal'), ['service'])
        assert.deepEqual(marked.Values('app_roles'), ['operator.full'])
        assert.deepEqual(marked.Values('email'), ['a@b.c'])
    })

    test('IdOf returns the client id of an agent: subject and throws for any other subject', () =>
    {
        assert.equal(AutomationPrincipal.IdOf(Fixture.Session(SessionClaims.Empty)), 'coordinator')
        const staff = new SessionRecord('id', 'staff:x', SessionClaims.Empty, new Date(0), new Date(0), new Date(0), new SessionPolicy(60_000))
        assert.throws(() => AutomationPrincipal.IdOf(staff))
    })
})
