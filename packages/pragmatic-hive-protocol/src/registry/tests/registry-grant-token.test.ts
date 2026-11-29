import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { SigningKeyPair } from '../../crypto/signing-key.js'
import { EnvelopeSigner } from '../../envelope/envelope-signer.js'
import { MessageKind } from '../../envelope/message-kind.js'
import { Participant } from '../../envelope/participant.js'
import { ProtocolVerificationError, VerificationFailure } from '../../envelope/protocol-verification-error.js'
import { HiveLevel } from '../../hive/hive-level.js'
import { FakeAgentChannel } from '../../testing/fake-agent-channel.js'
import { FakeHiveAgent } from '../../testing/fake-agents.js'
import { FakeClock } from '../../testing/fake-clock.js'
import { FakePlatform } from '../../testing/fake-platform.js'
import { DnsChallengeReady } from '../../dns/dns-challenge.js'
import { ProtocolDecodeError } from '../../wire/protocol-decode-error.js'
import { RegistryGrant, RegistryGrantRequest } from '../registry-grant.js'
import { RegistryGrantToken } from '../registry-grant-token.js'

class GrantWorld
{
    public static readonly HiveId = 'acme-hive'
    public readonly Clock = new FakeClock()
    public readonly Platform = new FakePlatform(this.Clock)
    public readonly Signer = new EnvelopeSigner(this.Platform.SigningKey, Participant.Platform, this.Clock)

    public Token(hiveId: string = GrantWorld.HiveId, signer: EnvelopeSigner = this.Signer): RegistryGrantToken
    {
        const grant = RegistryGrant.Issue(hiveId, this.Clock.Now())
        return RegistryGrantToken.Of(signer.Sign(MessageKind.RegistryGrant, Participant.Hive(hiveId), grant, RegistryGrant.LifetimeMs))
    }
}

describe('RegistryGrantToken', () =>
{
    it('a grant verifies with the trust root\'s public key and names its hive', async () =>
    {
        const world = new GrantWorld()
        const token = RegistryGrantToken.Parse(world.Token().Text)
        const grant = await token.Verify(world.Platform.TrustRoot, world.Clock)
        assert.equal(grant.HiveId, GrantWorld.HiveId)
        assert.equal(grant.Registry, RegistryGrant.RegistryHost)
        assert.equal(grant.ExpiresAt.getTime() - grant.IssuedAt.getTime(), RegistryGrant.LifetimeMs)
        assert.equal((await token.Verify(world.Platform.TrustRoot, world.Clock)).HiveId, GrantWorld.HiveId, 'the same grant verifies on every request')
    })

    it('an expired or foreign-signed grant is refused', async () =>
    {
        const world = new GrantWorld()
        const token = world.Token()
        world.Clock.Advance(RegistryGrant.LifetimeMs + 3 * 60_000)
        await assert.rejects(token.Verify(world.Platform.TrustRoot, world.Clock), (error: unknown) => error instanceof ProtocolVerificationError && error.Failure === VerificationFailure.Expired)

        const fresh = new GrantWorld()
        const foreign = new EnvelopeSigner(SigningKeyPair.Generate(), Participant.Platform, fresh.Clock)
        await assert.rejects(fresh.Token(GrantWorld.HiveId, foreign).Verify(fresh.Platform.TrustRoot, fresh.Clock), ProtocolVerificationError)

        assert.throws(() => RegistryGrantToken.Parse('not a token'), ProtocolVerificationError)
        assert.throws(() => RegistryGrantToken.Parse(''), ProtocolVerificationError)
    })

    it('a grant whose body names another hive than its audience is refused', async () =>
    {
        const world = new GrantWorld()
        const grant = RegistryGrant.Issue('other-hive', world.Clock.Now())
        const token = RegistryGrantToken.Of(world.Signer.Sign(MessageKind.RegistryGrant, Participant.Hive(GrantWorld.HiveId), grant, RegistryGrant.LifetimeMs))
        await assert.rejects(token.Verify(world.Platform.TrustRoot, world.Clock), ProtocolVerificationError)
    })

    it('the fake platform answers a hive request with a grant the hive and the proxy both verify', async () =>
    {
        const world = new GrantWorld()
        const hive = new FakeHiveAgent(new FakeAgentChannel(world.Platform), world.Clock)
        const enrolment = await hive.Enrol(world.Platform.IssueHiveCode('acme', HiveLevel.Enrolled), 'acme', HiveLevel.Enrolled)
        const reply = await hive.Send(MessageKind.RegistryGrantRequest, RegistryGrantRequest.Create())
        assert.ok(reply !== null && reply.Kind === MessageKind.RegistryGrant)
        const verified = await hive.Verifier().Verify(reply, MessageKind.RegistryGrant, RegistryGrant)
        assert.equal(verified.Body.HiveId, enrolment.HiveId)
        assert.equal((await RegistryGrantToken.Of(reply).Verify(world.Platform.TrustRoot, world.Clock)).HiveId, enrolment.HiveId)
        world.Platform.RevokeRegistry(enrolment.HiveId)
        assert.equal(await hive.Send(MessageKind.RegistryGrantRequest, RegistryGrantRequest.Create()), null, 'a revoked hive gets no grant')
    })

    it('an envelope of another kind is no grant', async () =>
    {
        const world = new GrantWorld()
        const other = world.Signer.Sign(MessageKind.DnsChallengeReady, Participant.Hive(GrantWorld.HiveId), DnsChallengeReady.Create('acme.hives.pragmatic-tech.ai'))
        await assert.rejects(RegistryGrantToken.Of(other).Verify(world.Platform.TrustRoot, world.Clock), (error: unknown) => error instanceof ProtocolVerificationError && error.Failure === VerificationFailure.WrongKind)
    })

    it('the token form fits in 1 KiB', () =>
    {
        const world = new GrantWorld()
        const longest = 'h' + 'a'.repeat(61) + '1'
        assert.equal(longest.length, 63)
        assert.ok(world.Token(longest).Text.length <= 1024, String(world.Token(longest).Text.length))
        assert.ok(world.Token().Text.length <= RegistryGrantToken.MaxChars)
        assert.throws(() => RegistryGrantToken.Parse('A'.repeat(RegistryGrantToken.MaxChars + 1)), ProtocolVerificationError)
    })

    it('a grant body outside the shape is refused at decode', () =>
    {
        const issued = new GrantWorld().Clock.Now()
        assert.throws(() => RegistryGrant.Parse({ HiveId: 'a', Registry: 'ghcr.io', IssuedAt: issued.toISOString(), ExpiresAt: issued.toISOString() }), ProtocolDecodeError)
        assert.throws(() => RegistryGrant.Parse({ HiveId: 'a', Registry: RegistryGrant.RegistryHost, IssuedAt: issued.toISOString(), ExpiresAt: issued.toISOString(), Extra: 1 }), ProtocolDecodeError)
        assert.throws(() => RegistryGrantRequest.Parse({ Extra: 1 }), ProtocolDecodeError)
    })
})
