import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Approval, ApprovalIds, ApprovalPreview, ApprovalStatus, RequestDigest } from '../approval.js'

class ApprovalFixture
{
    public static readonly Now = new Date('2026-12-05T12:00:00.000Z')
    public static readonly Past = new Date('2026-12-05T11:00:00.000Z')
    public static readonly Future = new Date('2026-12-05T13:00:00.000Z')

    public static Make(stored: ApprovalStatus, expiresAt: Date, ticketExpiresAt: Date | undefined, digest: string = 'd'): Approval
    {
        return new Approval('id1', 'p', 'act', 'POST', '/api/x', digest, '{}', ApprovalFixture.Past, expiresAt, stored, undefined, undefined, undefined, ticketExpiresAt)
    }

    public static Digest(method: string, path: string, query: string, body: string): string
    {
        return RequestDigest.Of(method, path, new URLSearchParams(query), Buffer.from(body))
    }
}


test('RequestDigest: query order does not matter', () =>
{
    assert.equal(ApprovalFixture.Digest('POST', '/a', 'a=1&b=2&a=0', 'x'), ApprovalFixture.Digest('POST', '/a', 'b=2&a=0&a=1', 'x'))
})

test('RequestDigest: method case does not matter', () =>
{
    assert.equal(ApprovalFixture.Digest('post', '/a', '', 'x'), ApprovalFixture.Digest('POST', '/a', '', 'x'))
})

test('RequestDigest: any change to body, path, method or query changes it', () =>
{
    const base = ApprovalFixture.Digest('POST', '/a', 'a=1', 'x')
    assert.match(base, /^[0-9a-f]{64}$/)
    assert.notEqual(base, ApprovalFixture.Digest('POST', '/a', 'a=1', 'y'))
    assert.notEqual(base, ApprovalFixture.Digest('POST', '/b', 'a=1', 'x'))
    assert.notEqual(base, ApprovalFixture.Digest('PUT', '/a', 'a=1', 'x'))
    assert.notEqual(base, ApprovalFixture.Digest('POST', '/a', 'a=2', 'x'))
    assert.notEqual(base, ApprovalFixture.Digest('POST', '/a', 'a=1&b=1', 'x'))
})

test('ApprovalPreview: redacts each sensitive key and keeps the rest', () =>
{
    const body = Buffer.from(JSON.stringify({ name: 'n', password: 'hunter2', token: 't' }))
    const preview = JSON.parse(ApprovalPreview.Of(body, ['password', 'token', 'absent']))
    assert.deepEqual(preview, { name: 'n', password: '[sensitive]', token: '[sensitive]' })
})

test('ApprovalPreview: non-object bodies give a byte count', () =>
{
    assert.equal(ApprovalPreview.Of(Buffer.from('not json'), []), '<8 bytes>')
    assert.equal(ApprovalPreview.Of(Buffer.from('[1,2]'), []), '<5 bytes>')
    assert.equal(ApprovalPreview.Of(Buffer.from('42'), []), '<2 bytes>')
    assert.equal(ApprovalPreview.Of(Buffer.alloc(0), []), '<0 bytes>')
    assert.equal(ApprovalPreview.Of(Buffer.from('null'), []), '<4 bytes>')
})

test('ApprovalPreview: truncates to 4096 characters', () =>
{
    const body = Buffer.from(JSON.stringify({ big: 'x'.repeat(10000) }))
    assert.equal(ApprovalPreview.Of(body, []).length, 4096)
})

test('ApprovalIds: unique base64url ids', () =>
{
    const a = ApprovalIds.New()
    assert.match(a, /^[A-Za-z0-9_-]{22}$/)
    assert.notEqual(a, ApprovalIds.New())
})

test('Approval.StatusAt: every transition', () =>
{
    assert.equal(ApprovalFixture.Make(ApprovalStatus.Pending, ApprovalFixture.Future, undefined).StatusAt(ApprovalFixture.Now), ApprovalStatus.Pending)
    assert.equal(ApprovalFixture.Make(ApprovalStatus.Pending, ApprovalFixture.Past, undefined).StatusAt(ApprovalFixture.Now), ApprovalStatus.Expired)
    assert.equal(ApprovalFixture.Make(ApprovalStatus.Approved, ApprovalFixture.Past, ApprovalFixture.Future).StatusAt(ApprovalFixture.Now), ApprovalStatus.Approved)
    assert.equal(ApprovalFixture.Make(ApprovalStatus.Approved, ApprovalFixture.Past, ApprovalFixture.Past).StatusAt(ApprovalFixture.Now), ApprovalStatus.Expired)
    assert.equal(ApprovalFixture.Make(ApprovalStatus.Refused, ApprovalFixture.Past, undefined).StatusAt(ApprovalFixture.Now), ApprovalStatus.Refused)
    assert.equal(ApprovalFixture.Make(ApprovalStatus.Used, ApprovalFixture.Past, ApprovalFixture.Past).StatusAt(ApprovalFixture.Now), ApprovalStatus.Used)
})

test('Approval.ToView: never includes the digest, ISO dates, optional fields only when present', () =>
{
    const digest = 'SECRETDIGEST'
    const bare = ApprovalFixture.Make(ApprovalStatus.Pending, ApprovalFixture.Future, undefined, digest).ToView(ApprovalFixture.Now)
    assert.deepEqual(bare, { id: 'id1', status: 'pending', action: 'act', method: 'POST', path: '/api/x', preview: '{}', submittedAt: ApprovalFixture.Past.toISOString(), expiresAt: ApprovalFixture.Future.toISOString() })
    const full = new Approval('id1', 'p', 'act', 'POST', '/api/x', digest, '{}', ApprovalFixture.Past, ApprovalFixture.Future, ApprovalStatus.Approved, 'op', ApprovalFixture.Now, 'ok', ApprovalFixture.Future).ToView(ApprovalFixture.Now)
    assert.equal(full.resolvedBy, 'op')
    assert.equal(full.resolvedAt, ApprovalFixture.Now.toISOString())
    assert.equal(full.reason, 'ok')
    assert.equal(full.ticketExpiresAt, ApprovalFixture.Future.toISOString())
    for (const view of [bare, full])
    {
        assert.ok(!JSON.stringify(view).includes(digest))
    }
})

test('Approval.ToView: carries the link when one is given, and omits it otherwise', () =>
{
    const approval = ApprovalFixture.Make(ApprovalStatus.Pending, ApprovalFixture.Future, undefined)
    assert.equal(approval.ToView(ApprovalFixture.Now, 'https://x.example/?approval=id1').link, 'https://x.example/?approval=id1')
    assert.equal('link' in approval.ToView(ApprovalFixture.Now), false)
    assert.equal('link' in approval.ToView(ApprovalFixture.Now, undefined), false)
})
