import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { SigningKeyPair } from '../../crypto/signing-key.js'
import { EnvelopeSigner } from '../../envelope/envelope-signer.js'
import { EnvelopeVerifier, KeyDirectory } from '../../envelope/envelope-verifier.js'
import { MessageKind, MessageKinds } from '../../envelope/message-kind.js'
import { InMemoryNonceLedger } from '../../envelope/nonce-ledger.js'
import { Participant, ParticipantRole } from '../../envelope/participant.js'
import { ProtocolVerificationError, VerificationFailure } from '../../envelope/protocol-verification-error.js'
import { SignedEnvelope } from '../../envelope/signed-envelope.js'
import { FakeClock } from '../../testing/fake-clock.js'
import { ProtocolDecodeError } from '../../wire/protocol-decode-error.js'
import { ControlPlaneUpgrade, type ControlPlaneUpgradeOptions } from '../control-plane-upgrade.js'

const Order: ControlPlaneUpgradeOptions = {
    Component: 'platform-admin',
    TargetDigest: 'sha256:' + 'a'.repeat(64),
    TargetVersion: '0.1.41',
    DumpBeforeRoll: true,
}

class UpgradeWorld
{
    public static readonly HostId = 'frontdoor-host'
    public readonly Clock = new FakeClock()
    public readonly TrustRoot = SigningKeyPair.Generate()
    public readonly Signer = new EnvelopeSigner(this.TrustRoot, Participant.Platform, this.Clock)

    public Verifier(hostId: string = UpgradeWorld.HostId): EnvelopeVerifier
    {
        return new EnvelopeVerifier({
            Self: Participant.Host(hostId),
            Keys: new KeyDirectory().Add(Participant.Platform, this.TrustRoot.PublicKey),
            Nonces: new InMemoryNonceLedger(this.Clock),
            Clock: this.Clock,
        })
    }
}

describe('ControlPlaneUpgrade', () =>
{
    it('round-trips through JSON, pinning the digest, version and dump flag and minting a nonce', () =>
    {
        const order = ControlPlaneUpgrade.Create(Order, new Date('2026-12-20T00:00:00.000Z'))
        assert.equal(order.Component, 'platform-admin')
        assert.equal(order.TargetDigest, Order.TargetDigest)
        assert.equal(order.TargetVersion, '0.1.41')
        assert.equal(order.DumpBeforeRoll, true)
        // A fresh nonce was minted and is within the protocol nonce shape.
        assert.match(order.Nonce, /^[A-Za-z0-9_-]{22,64}$/)
        assert.deepEqual(ControlPlaneUpgrade.Parse(order.ToJson()).ToJson(), order.ToJson())

        const noDump = ControlPlaneUpgrade.Create({ ...Order, DumpBeforeRoll: false }, new Date('2026-12-20T00:00:00.000Z'))
        assert.equal(noDump.DumpBeforeRoll, false)
        assert.equal(ControlPlaneUpgrade.Parse(noDump.ToJson()).DumpBeforeRoll, false)
    })

    it('refuses an unknown or missing member and a malformed field', () =>
    {
        const good = ControlPlaneUpgrade.Create(Order, new Date('2026-12-20T00:00:00.000Z')).ToJson()
        assert.throws(() => ControlPlaneUpgrade.Parse({ ...good, Extra: 'x' }), ProtocolDecodeError)
        const { Nonce: _dropped, ...withoutNonce } = good
        assert.throws(() => ControlPlaneUpgrade.Parse(withoutNonce), ProtocolDecodeError)
        // A tag, not a digest, is refused: the executor pins to the digest only.
        assert.throws(() => ControlPlaneUpgrade.Parse({ ...good, TargetDigest: 'platform-admin:0.1.41' }), ProtocolDecodeError)
        // A component name with uppercase or free text is outside the component pattern.
        assert.throws(() => ControlPlaneUpgrade.Parse({ ...good, Component: 'Platform Admin' }), ProtocolDecodeError)
        // A non-semantic version is refused.
        assert.throws(() => ControlPlaneUpgrade.Parse({ ...good, TargetVersion: 'latest' }), ProtocolDecodeError)
        // The dump flag is a boolean, never a string.
        assert.throws(() => ControlPlaneUpgrade.Parse({ ...good, DumpBeforeRoll: 'true' }), ProtocolDecodeError)
    })

    it('is registered as a platform-to-host standing order', () =>
    {
        const rule = MessageKinds.Rule(MessageKind.ControlPlaneUpgrade)
        assert.deepEqual([...rule.Issuers], [ParticipantRole.Platform])
        assert.deepEqual([...rule.Audiences], [ParticipantRole.Host])
        assert.equal(rule.SelfSigned, false)
    })

    it('an order signed by the trust root verifies on the host executor', async () =>
    {
        const world = new UpgradeWorld()
        const order = ControlPlaneUpgrade.Create(Order, world.Clock.Now())
        const envelope = world.Signer.Sign(MessageKind.ControlPlaneUpgrade, Participant.Host(UpgradeWorld.HostId), order)
        const verified = await world.Verifier().Verify(envelope, MessageKind.ControlPlaneUpgrade, ControlPlaneUpgrade)
        assert.equal(verified.Body.Component, 'platform-admin')
        assert.equal(verified.Body.TargetDigest, Order.TargetDigest)
        assert.equal(verified.Body.DumpBeforeRoll, true)
    })

    it('rejects a tampered body, a foreign signer and an order addressed to another host', async () =>
    {
        const world = new UpgradeWorld()
        const order = ControlPlaneUpgrade.Create(Order, world.Clock.Now())

        // Tamper: edit the signed digest in the delivered envelope; the stored signature no longer covers the body.
        const envelope = world.Signer.Sign(MessageKind.ControlPlaneUpgrade, Participant.Host(UpgradeWorld.HostId), order)
        const tampered = envelope.ToJson()
        tampered.Body = { ...tampered.Body, TargetDigest: 'sha256:' + 'b'.repeat(64) }
        await assert.rejects(
            world.Verifier().Verify(SignedEnvelope.Parse(tampered), MessageKind.ControlPlaneUpgrade, ControlPlaneUpgrade),
            (error: unknown) => error instanceof ProtocolVerificationError && error.Failure === VerificationFailure.BadSignature)

        // A foreign signer's key is unknown to the host.
        const foreign = new EnvelopeSigner(SigningKeyPair.Generate(), Participant.Platform, world.Clock)
        const forged = foreign.Sign(MessageKind.ControlPlaneUpgrade, Participant.Host(UpgradeWorld.HostId), order)
        await assert.rejects(world.Verifier().Verify(forged, MessageKind.ControlPlaneUpgrade, ControlPlaneUpgrade), ProtocolVerificationError)

        // An order addressed to another host is refused by the audience check.
        const toUs = world.Signer.Sign(MessageKind.ControlPlaneUpgrade, Participant.Host('other-host'), order)
        await assert.rejects(
            world.Verifier().Verify(toUs, MessageKind.ControlPlaneUpgrade, ControlPlaneUpgrade),
            (error: unknown) => error instanceof ProtocolVerificationError && error.Failure === VerificationFailure.WrongAudience)
    })
})
