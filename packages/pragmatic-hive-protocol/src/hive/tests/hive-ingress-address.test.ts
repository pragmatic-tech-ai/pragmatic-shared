import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { MessageKind, MessageKinds } from '../../envelope/message-kind.js'
import { ParticipantRole } from '../../envelope/participant.js'
import { ProtocolDecodeError } from '../../wire/protocol-decode-error.js'
import { HiveIngressAddress } from '../hive-ingress-address.js'

describe('HiveIngressAddress', () =>
{
    it('round-trips an ingress address and refuses a bad one', () =>
    {
        const msg = HiveIngressAddress.Create('203.0.113.7')
        assert.equal(msg.Address, '203.0.113.7')
        assert.deepEqual(HiveIngressAddress.Parse(msg.ToJson()).ToJson(), msg.ToJson())
        assert.equal(HiveIngressAddress.Create('hive.example.com').Address, 'hive.example.com')
        assert.throws(() => HiveIngressAddress.Create('not a host'), ProtocolDecodeError)
        assert.throws(() => HiveIngressAddress.Parse({ Address: '203.0.113.7', Extra: 1 }), ProtocolDecodeError)
    })

    it('is a hive-signed, platform-addressed kind', () =>
    {
        const rule = MessageKinds.Rule(MessageKind.HiveIngressAddress)
        assert.deepEqual([...rule.Issuers], [ParticipantRole.Hive])
        assert.deepEqual([...rule.Audiences], [ParticipantRole.Platform])
        assert.equal(rule.SelfSigned, false)
    })
})
