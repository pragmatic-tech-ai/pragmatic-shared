import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { EnvelopeSigningError } from '../../envelope/envelope-signer.js'
import { MessageKind } from '../../envelope/message-kind.js'
import { HiveLevel } from '../../hive/hive-level.js'
import { FakeAgentChannel } from '../../testing/fake-agent-channel.js'
import { FakeHiveAgent } from '../../testing/fake-agents.js'
import { FakeClock } from '../../testing/fake-clock.js'
import { FakePlatform } from '../../testing/fake-platform.js'
import { ProtocolDecodeError } from '../../wire/protocol-decode-error.js'
import { DnsChallengeClear, DnsChallengeReady, DnsChallengeRequest } from '../dns-challenge.js'

class ChallengeWorld
{
    public static readonly Name = 'acme.hives.pragmatic-tech.ai'
    public static readonly Value = 'A'.repeat(43)
    public readonly Clock = new FakeClock()
    public readonly Platform = new FakePlatform(this.Clock)
    public readonly Channel = new FakeAgentChannel(this.Platform)

    public async Hive(): Promise<FakeHiveAgent>
    {
        const hive = new FakeHiveAgent(this.Channel, this.Clock)
        await hive.Enrol(this.Platform.IssueHiveCode('acme', HiveLevel.Enrolled), 'acme', HiveLevel.Enrolled)
        return hive
    }
}

describe('DnsChallenge messages', () =>
{
    it('a challenge request names one hive name and a 43-character base64url value', () =>
    {
        const request = DnsChallengeRequest.Create(ChallengeWorld.Name, ChallengeWorld.Value)
        assert.equal(request.Name, ChallengeWorld.Name)
        assert.deepEqual(DnsChallengeRequest.Parse(request.ToJson()).ToJson(), request.ToJson())
        assert.throws(() => DnsChallengeRequest.Create(ChallengeWorld.Name, 'A'.repeat(42)), ProtocolDecodeError)
        assert.throws(() => DnsChallengeRequest.Create(ChallengeWorld.Name, 'A'.repeat(44)), ProtocolDecodeError)
        assert.throws(() => DnsChallengeRequest.Create(ChallengeWorld.Name, 'A'.repeat(42) + '='), ProtocolDecodeError)
        assert.throws(() => DnsChallengeRequest.Parse({ Name: ChallengeWorld.Name, Value: ChallengeWorld.Value, Extra: 1 }), ProtocolDecodeError)
        assert.equal(DnsChallengeReady.Create(ChallengeWorld.Name).Name, ChallengeWorld.Name)
        assert.equal(DnsChallengeClear.Create(ChallengeWorld.Name).Name, ChallengeWorld.Name)
    })

    it('only a hive may sign a request; only the platform a ready', async () =>
    {
        const world = new ChallengeWorld()
        const hive = await world.Hive()
        const reply = await hive.Send(MessageKind.DnsChallengeRequest, DnsChallengeRequest.Create(ChallengeWorld.Name, ChallengeWorld.Value))
        assert.ok(reply !== null && reply.Kind === MessageKind.DnsChallengeReady)
        const ready = (await hive.Verifier().Verify(reply, MessageKind.DnsChallengeReady, DnsChallengeReady)).Body
        assert.equal(ready.Name, ChallengeWorld.Name)
        assert.equal(world.Platform.ReceivedOf<DnsChallengeRequest>(MessageKind.DnsChallengeRequest).length, 1)
        await hive.Send(MessageKind.DnsChallengeClear, DnsChallengeClear.Create(ChallengeWorld.Name))
        assert.equal(world.Platform.ReceivedOf<DnsChallengeClear>(MessageKind.DnsChallengeClear).length, 1)
        await assert.rejects(hive.Send(MessageKind.DnsChallengeReady, DnsChallengeReady.Create(ChallengeWorld.Name)), EnvelopeSigningError)
    })

    it('a name with two labels under hives.pragmatic-tech.ai is refused at decode', () =>
    {
        assert.throws(() => DnsChallengeRequest.Create('a.b.hives.pragmatic-tech.ai', ChallengeWorld.Value), ProtocolDecodeError)
        assert.throws(() => DnsChallengeReady.Create('acme.example.com'), ProtocolDecodeError)
        assert.throws(() => DnsChallengeClear.Create('_acme-challenge.acme.hives.pragmatic-tech.ai'), ProtocolDecodeError)
    })
})
