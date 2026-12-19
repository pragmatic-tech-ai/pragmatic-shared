import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { SigningKeyPair } from '../../crypto/signing-key.js'
import { EnvelopeSigner } from '../../envelope/envelope-signer.js'
import { EnvelopeVerifier, KeyDirectory } from '../../envelope/envelope-verifier.js'
import { MessageKind, MessageKinds } from '../../envelope/message-kind.js'
import { InMemoryNonceLedger } from '../../envelope/nonce-ledger.js'
import { Participant, ParticipantRole } from '../../envelope/participant.js'
import { ProtocolVerificationError, VerificationFailure } from '../../envelope/protocol-verification-error.js'
import { FakeClock } from '../../testing/fake-clock.js'
import { ProtocolDecodeError } from '../../wire/protocol-decode-error.js'
import { ParentLinkGrant, ParentLinkRequest, type ParentLinkMaterial } from '../parent-link-grant.js'

const Material: ParentLinkMaterial = {
    Issuer: 'https://login.pragmatic-tech.ai/realms/org-acme',
    ClientId: 'broker-acme',
    ClientSecret: 'VGhpcy1pcy1hLXRlc3Qtc2VjcmV0LTMyLWJ5dGVz',
    Groups: ['/operators', '/tenant-admins/acme'],
    GroupsClaim: undefined,
}

const ThrowawayCa = '-----BEGIN CERTIFICATE-----\nMIIBszCCAVmgAwIBAgIUTESTONLYTESTONLYTESTONLY0123456wCgYIKoZIzj0EAwIw\n-----END CERTIFICATE-----\n'

class GrantWorld
{
    public static readonly HiveId = 'acme-hive'
    public readonly Clock = new FakeClock()
    public readonly TrustRoot = SigningKeyPair.Generate()
    public readonly Signer = new EnvelopeSigner(this.TrustRoot, Participant.Platform, this.Clock)

    public Verifier(hiveId: string = GrantWorld.HiveId): EnvelopeVerifier
    {
        return new EnvelopeVerifier({
            Self: Participant.Hive(hiveId),
            Keys: new KeyDirectory().Add(Participant.Platform, this.TrustRoot.PublicKey),
            Nonces: new InMemoryNonceLedger(this.Clock),
            Clock: this.Clock,
        })
    }
}

describe('ParentLinkGrant', () =>
{
    it('round-trips through JSON, stamping the lifetime and carrying the two-tier operator groups and an optional groups claim', () =>
    {
        const grant = ParentLinkGrant.Issue(GrantWorld.HiveId, Material, new Date('2026-12-18T00:00:00.000Z'))
        assert.equal(grant.ExpiresAt.getTime() - grant.IssuedAt.getTime(), ParentLinkGrant.LifetimeMs)
        assert.equal(grant.GroupsClaim, null)
        // Both the org-admin group and the per-tenant admin group survive the round trip, in order.
        assert.deepEqual([...grant.Groups], ['/operators', '/tenant-admins/acme'])
        assert.deepEqual(ParentLinkGrant.Parse(grant.ToJson()).ToJson(), grant.ToJson())

        const withClaim = ParentLinkGrant.Issue(GrantWorld.HiveId, { ...Material, GroupsClaim: 'groups' }, new Date('2026-12-18T00:00:00.000Z'))
        assert.equal(withClaim.GroupsClaim, 'groups')
        assert.equal(ParentLinkGrant.Parse(withClaim.ToJson()).GroupsClaim, 'groups')
    })

    it('carries a private parent CA only when one is supplied, and a grant without one keeps the shape older hives accept', () =>
    {
        const issuedAt = new Date('2026-12-18T00:00:00.000Z')
        const plain = ParentLinkGrant.Issue(GrantWorld.HiveId, Material, issuedAt)
        assert.equal(plain.Ca, null)
        assert.equal(Object.hasOwn(plain.ToJson(), 'Ca'), false)

        const withCa = ParentLinkGrant.Issue(GrantWorld.HiveId, { ...Material, Ca: ThrowawayCa }, issuedAt)
        assert.equal(withCa.Ca, ThrowawayCa)
        assert.equal(ParentLinkGrant.Parse(withCa.ToJson()).Ca, ThrowawayCa)
        assert.deepEqual(ParentLinkGrant.Parse(withCa.ToJson()).ToJson(), withCa.ToJson())

        // A CA that is not a PEM certificate, or that is oversized, or that is null, is refused.
        const good = withCa.ToJson()
        assert.throws(() => ParentLinkGrant.Parse({ ...good, Ca: 'not a certificate' }), ProtocolDecodeError)
        assert.throws(() => ParentLinkGrant.Parse({ ...good, Ca: null }), ProtocolDecodeError)
        const oversized = '-----BEGIN CERTIFICATE-----\n' + 'A'.repeat(40000) + '\n-----END CERTIFICATE-----\n'
        assert.throws(() => ParentLinkGrant.Parse({ ...good, Ca: oversized }), ProtocolDecodeError)
    })

    it('refuses an unknown or missing member and a malformed field', () =>
    {
        const good = ParentLinkGrant.Issue(GrantWorld.HiveId, Material, new Date('2026-12-18T00:00:00.000Z')).ToJson()
        assert.throws(() => ParentLinkGrant.Parse({ ...good, Extra: 'x' }), ProtocolDecodeError)
        const { Groups: _dropped, ...withoutGroups } = good
        assert.throws(() => ParentLinkGrant.Parse(withoutGroups), ProtocolDecodeError)
        // An empty group set is refused: a parent link must map at least the org-admin group.
        assert.throws(() => ParentLinkGrant.Parse({ ...good, Groups: [] }), ProtocolDecodeError)
        // A malformed group entry (a space is outside the Subject pattern) is refused.
        assert.throws(() => ParentLinkGrant.Parse({ ...good, Groups: ['has spaces'] }), ProtocolDecodeError)
        assert.throws(() => ParentLinkGrant.Parse({ ...good, Issuer: 'http://insecure.example/realms/x' }), ProtocolDecodeError)
        assert.throws(() => ParentLinkGrant.Parse({ ...good, ClientSecret: 'has spaces and symbols !' }), ProtocolDecodeError)
    })

    it('a grant signed by the trust root verifies on the hive side and names its hive', async () =>
    {
        const world = new GrantWorld()
        const grant = ParentLinkGrant.Issue(GrantWorld.HiveId, Material, world.Clock.Now())
        const envelope = world.Signer.Sign(MessageKind.ParentLinkGrant, Participant.Hive(GrantWorld.HiveId), grant, ParentLinkGrant.LifetimeMs)
        const verified = await world.Verifier().Verify(envelope, MessageKind.ParentLinkGrant, ParentLinkGrant)
        assert.equal(verified.Body.HiveId, GrantWorld.HiveId)
        assert.equal(verified.Body.ClientId, Material.ClientId)
        assert.equal(verified.Body.ClientSecret, Material.ClientSecret)
    })

    it('a grant from a foreign signer or addressed to another hive is refused', async () =>
    {
        const world = new GrantWorld()
        const grant = ParentLinkGrant.Issue(GrantWorld.HiveId, Material, world.Clock.Now())

        const foreign = new EnvelopeSigner(SigningKeyPair.Generate(), Participant.Platform, world.Clock)
        const forged = foreign.Sign(MessageKind.ParentLinkGrant, Participant.Hive(GrantWorld.HiveId), grant, ParentLinkGrant.LifetimeMs)
        await assert.rejects(world.Verifier().Verify(forged, MessageKind.ParentLinkGrant, ParentLinkGrant), ProtocolVerificationError)

        const toUs = world.Signer.Sign(MessageKind.ParentLinkGrant, Participant.Hive('other-hive'), grant, ParentLinkGrant.LifetimeMs)
        await assert.rejects(world.Verifier().Verify(toUs, MessageKind.ParentLinkGrant, ParentLinkGrant), (error: unknown) => error instanceof ProtocolVerificationError && error.Failure === VerificationFailure.WrongAudience)
    })
})

describe('ParentLinkRequest', () =>
{
    it('carries an empty body and is registered as a hive-to-platform exchange', () =>
    {
        assert.deepEqual(ParentLinkRequest.Create().ToJson(), {})
        assert.throws(() => ParentLinkRequest.Parse({ HiveId: 'acme-hive' }), ProtocolDecodeError)

        const request = MessageKinds.Rule(MessageKind.ParentLinkRequest)
        assert.deepEqual([...request.Issuers], [ParticipantRole.Hive])
        assert.deepEqual([...request.Audiences], [ParticipantRole.Platform])
        assert.equal(request.SelfSigned, false)

        const grant = MessageKinds.Rule(MessageKind.ParentLinkGrant)
        assert.deepEqual([...grant.Issuers], [ParticipantRole.Platform])
        assert.deepEqual([...grant.Audiences], [ParticipantRole.Hive])
    })
})
