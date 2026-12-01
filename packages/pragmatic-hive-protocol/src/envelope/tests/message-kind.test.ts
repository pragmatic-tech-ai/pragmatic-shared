import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { FreshnessPolicy, MessageKind, MessageKinds } from '../message-kind.js'
import { ParticipantRole } from '../participant.js'

class Samples
{
    public static readonly Requests: readonly MessageKind[] = [MessageKind.ConsoleAdvert, MessageKind.ConsoleDomainVerify]
    public static readonly Responses: readonly MessageKind[] = [MessageKind.ConsoleAdvertAccepted, MessageKind.ConsoleDomainVerified]
}

describe('console advert kinds', () =>
{
    it('are in the kind table', () =>
    {
        for (const kind of [...Samples.Requests, ...Samples.Responses])
        {
            assert.ok(MessageKinds.All.includes(kind))
            assert.ok(MessageKinds.Rule(kind) !== undefined)
        }
    })

    it('request kinds go Hive to Platform, response kinds Platform to Hive', () =>
    {
        for (const kind of Samples.Requests)
        {
            assert.deepEqual(MessageKinds.Rule(kind).Issuers, [ParticipantRole.Hive])
            assert.deepEqual(MessageKinds.Rule(kind).Audiences, [ParticipantRole.Platform])
        }
        for (const kind of Samples.Responses)
        {
            assert.deepEqual(MessageKinds.Rule(kind).Issuers, [ParticipantRole.Platform])
            assert.deepEqual(MessageKinds.Rule(kind).Audiences, [ParticipantRole.Hive])
        }
    })

    it('are not self-signed and use the exchange freshness', () =>
    {
        for (const kind of [...Samples.Requests, ...Samples.Responses])
        {
            assert.equal(MessageKinds.Rule(kind).SelfSigned, false)
            assert.equal(MessageKinds.Rule(kind).Freshness, FreshnessPolicy.Exchange)
        }
    })
})
