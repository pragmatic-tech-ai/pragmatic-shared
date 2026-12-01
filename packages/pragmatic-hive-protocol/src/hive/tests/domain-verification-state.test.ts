import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { DomainVerificationState } from '../console-advert-message.js'

class StatePins
{
    public static readonly Wire: Record<string, string> = {
        Approved: 'approved',
        Verified: 'verified',
        VerifiedContested: 'verified-contested',
        Revoked: 'revoked',
        Pending: 'pending',
    }
}

describe('DomainVerificationState', () =>
{
    it('pins the wire string values mirrored by the tenant plane\'s DomainApprovalState', () =>
    {
        assert.deepEqual({ ...DomainVerificationState }, StatePins.Wire)
    })
})
