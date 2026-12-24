import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { SealedBlobError } from '../../crypto/sealed-blob.js'
import { SealingKeyPair } from '../../crypto/sealing-key.js'
import { Participant } from '../../envelope/participant.js'
import { ProtocolDecodeError } from '../../wire/protocol-decode-error.js'
import { IdpTargetSecret, TenantIdpTargetHandover } from '../idp-target.js'

describe('IdpTargetSecret', () =>
{
    it('round-trips through canonical bytes and refuses a non-object or unknown member', () =>
    {
        const secret = new IdpTargetSecret('admin-token-xyz', '-----BEGIN CERTIFICATE-----\nMII...\n-----END CERTIFICATE-----')
        const back = IdpTargetSecret.FromBytes(secret.ToBytes())
        assert.equal(back.AdminToken, secret.AdminToken)
        assert.equal(back.Ca, secret.Ca)
        assert.throws(() => IdpTargetSecret.FromBytes(Buffer.from('not json')), ProtocolDecodeError)
        assert.throws(() => IdpTargetSecret.Parse({ AdminToken: 'x', Ca: 'y', Extra: 'z' }), ProtocolDecodeError)
        assert.throws(() => IdpTargetSecret.Parse({ AdminToken: 'x' }), ProtocolDecodeError)
    })
})

describe('TenantIdpTargetHandover', () =>
{
    it('seals the admin token and CA to the platform key, bound to hive, tenant, rotation and expiry', () =>
    {
        const platform = SealingKeyPair.Generate()
        const hive = Participant.Hive('hive-1')
        const expiresAt = new Date('2026-11-27T10:00:00.000Z')
        const secret = new IdpTargetSecret('admin-token-xyz', 'ca-pem-bytes')
        const handover = TenantIdpTargetHandover.Create({ Hive: hive, Tenant: 'acme', Rotation: 1, ExpiresAt: expiresAt, Secret: secret, SealingKey: platform.PublicKey })
        const wire = JSON.stringify(handover.ToJson())
        assert.ok(!wire.includes('admin-token-xyz'))
        assert.ok(!wire.includes('ca-pem-bytes'))
        assert.equal(handover.TargetReference, 'idp-targets/acme')
        const received = TenantIdpTargetHandover.Parse(JSON.parse(wire))
        const opened = received.Open(platform, hive)
        assert.equal(opened.AdminToken, 'admin-token-xyz')
        assert.equal(opened.Ca, 'ca-pem-bytes')
        assert.throws(() => received.Open(platform, Participant.Hive('hive-2')), SealedBlobError)
        assert.throws(() => TenantIdpTargetHandover.Parse({ ...handover.ToJson(), Rotation: 2 }).Open(platform, hive), SealedBlobError)
        assert.throws(() => TenantIdpTargetHandover.Parse({ ...handover.ToJson(), Tenant: 'other' }), ProtocolDecodeError)
        assert.throws(() => received.Open(SealingKeyPair.Generate(), hive), SealedBlobError)
    })
})
