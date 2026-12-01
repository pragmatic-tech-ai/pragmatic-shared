import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ProtocolDecodeError } from '../../wire/protocol-decode-error.js'
import { ConsoleAdvert, ConsoleAdvertAccepted, ConsoleDomainVerified, ConsoleDomainVerify, DomainVerificationState } from '../console-advert-message.js'

class Samples
{
    public static readonly Token = 'T'.repeat(43)
    public static readonly Url = 'https://console-x.example.com'
    public static readonly Stamp = '2026-12-01T10:00:00.000Z'

    public static Answer(): Record<string, unknown>
    {
        return { Domain: 'example.com', Token: Samples.Token, Verified: false, State: DomainVerificationState.Pending, LastCheckedAt: null }
    }
}

describe('ConsoleAdvert', () =>
{
    it('round-trips consoleUrl, fingerprints and emailDomains', () =>
    {
        const body = ConsoleAdvert.Parse({ ConsoleUrl: Samples.Url, Fingerprints: ['a'.repeat(64)], EmailDomains: ['example.com'] })
        assert.deepEqual(ConsoleAdvert.Parse(body.ToJson()).ToJson(), body.ToJson())
    })

    it('rejects a malformed shape', () =>
    {
        assert.throws(() => ConsoleAdvert.Parse({ ConsoleUrl: 1, Fingerprints: [], EmailDomains: [] }), ProtocolDecodeError)
    })

    it('rejects an unknown member and a malformed fingerprint', () =>
    {
        assert.throws(() => ConsoleAdvert.Parse({ ConsoleUrl: Samples.Url, Fingerprints: [], EmailDomains: [], Extra: 1 }), ProtocolDecodeError)
        assert.throws(() => ConsoleAdvert.Parse({ ConsoleUrl: Samples.Url, Fingerprints: ['xyz'], EmailDomains: [] }), ProtocolDecodeError)
    })
})

describe('ConsoleAdvertAccepted', () =>
{
    it('round-trips with the optional members present', () =>
    {
        const body = ConsoleAdvertAccepted.Parse({ RefusedEmailDomains: ['bad.com'], OwnerResetAt: Samples.Stamp, DomainVerifications: [Samples.Answer()] })
        assert.equal(body.OwnerResetAt, Samples.Stamp)
        assert.equal(body.DomainVerifications?.[0]?.Domain, 'example.com')
        assert.deepEqual(ConsoleAdvertAccepted.Parse(body.ToJson()).ToJson(), body.ToJson())
    })

    it('round-trips with the optional members absent', () =>
    {
        const body = ConsoleAdvertAccepted.Parse({ RefusedEmailDomains: [], OwnerResetAt: null, DomainVerifications: null })
        assert.equal(body.OwnerResetAt, undefined)
        assert.equal(body.DomainVerifications, undefined)
        assert.deepEqual(ConsoleAdvertAccepted.Parse(body.ToJson()).ToJson(), body.ToJson())
    })

    it('rejects a malformed shape', () =>
    {
        assert.throws(() => ConsoleAdvertAccepted.Parse({ RefusedEmailDomains: 'x', OwnerResetAt: null, DomainVerifications: null }), ProtocolDecodeError)
    })
})

describe('ConsoleDomainVerify', () =>
{
    it('round-trips a domain', () =>
    {
        const body = ConsoleDomainVerify.Parse({ Domain: 'example.com' })
        assert.deepEqual(ConsoleDomainVerify.Parse(body.ToJson()).ToJson(), body.ToJson())
    })

    it('rejects a malformed shape', () =>
    {
        assert.throws(() => ConsoleDomainVerify.Parse({ Domain: 1 }), ProtocolDecodeError)
    })
})

describe('ConsoleDomainVerified', () =>
{
    it('round-trips a verification answer', () =>
    {
        const body = ConsoleDomainVerified.Parse({ Verification: Samples.Answer() })
        assert.equal(body.Verification.State, DomainVerificationState.Pending)
        assert.deepEqual(ConsoleDomainVerified.Parse(body.ToJson()).ToJson(), body.ToJson())
    })

    it('rejects an unknown state', () =>
    {
        assert.throws(() => ConsoleDomainVerified.Parse({ Verification: { ...Samples.Answer(), State: 'bogus' } }), ProtocolDecodeError)
    })
})
