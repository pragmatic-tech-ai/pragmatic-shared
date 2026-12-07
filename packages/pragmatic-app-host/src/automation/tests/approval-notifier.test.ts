import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ApprovalNotice, ApprovalNotifyError } from '../approval-notifier.js'
import type { IApprovalNotifier } from '../approval-notifier.js'
import { AutomationGate } from '../automation-gate.js'
import { AutomationLinks } from '../automation-links.js'
import { InMemoryAutomationPolicyRepository } from '../automation-policy-repository.js'
import { InMemoryApprovalRepository } from '../approval-repository.js'
import { Approval, ApprovalStatus } from '../approval.js'

class NoticeFixture
{
    public static readonly Submitted = new Date('2026-12-07T10:00:00.000Z')
    public static readonly Expires = new Date('2026-12-07T11:00:00.000Z')

    public static Approval(): Approval
    {
        return new Approval('ap-1', 'coordinator', 'platform.tenant.create', 'POST', '/api/tenants', 'digest', '{"secret":"[sensitive]"}', NoticeFixture.Submitted, NoticeFixture.Expires, ApprovalStatus.Pending, undefined, undefined, undefined, undefined)
    }
}

class SilentNotifier implements IApprovalNotifier
{
    public Queued(_notice: ApprovalNotice): Promise<void>
    {
        return Promise.resolve()
    }
}

describe('ApprovalNotice', () =>
{
    it('is frozen and holds its own copies of the dates', () =>
    {
        const submitted = new Date(NoticeFixture.Submitted)
        const notice = new ApprovalNotice('ap-1', 'platform.x', 'coordinator', submitted, NoticeFixture.Expires, undefined, 'platform')
        submitted.setTime(0)
        assert.equal(notice.SubmittedAt.toISOString(), NoticeFixture.Submitted.toISOString())
        assert.ok(Object.isFrozen(notice))
        assert.throws(() => { (notice as unknown as Record<string, unknown>).ApprovalId = 'other' })
    })
})

describe('AutomationGate notice', () =>
{
    it('builds the notice of an approval: every field, the link and the console, never the preview, method or path', () =>
    {
        const gate = new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository(), () => new Date(), { Console: 'platform', Links: new AutomationLinks('https://admin.example.com'), Notifier: new SilentNotifier() })
        const notice = gate.NoticeFor(NoticeFixture.Approval())
        assert.deepEqual({ ...notice }, {
            ApprovalId: 'ap-1',
            ActionId: 'platform.tenant.create',
            Principal: 'coordinator',
            SubmittedAt: NoticeFixture.Submitted,
            ExpiresAt: NoticeFixture.Expires,
            Link: 'https://admin.example.com/?approval=ap-1',
            Console: 'platform',
        })
        const text = JSON.stringify(notice)
        for (const absent of ['sensitive', 'POST', '/api/tenants', 'digest'])
        {
            assert.ok(!text.includes(absent), absent)
        }
    })

    it('has no link without links', () =>
    {
        const gate = new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository(), () => new Date(), { Console: 'tenant', Notifier: new SilentNotifier() })
        assert.equal(gate.NoticeFor(NoticeFixture.Approval()).Link, undefined)
    })

    it('refuses a notifier without the console it reports for', () =>
    {
        assert.throws(() => new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository(), () => new Date(), { Notifier: new SilentNotifier() }), /Console/)
        assert.throws(() => new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository(), () => new Date(), { Console: ' ', Notifier: new SilentNotifier() }), /Console/)
    })

    it('bounds notifications at 16 in flight and 120 s each by default, and refuses a nonsensical limit', () =>
    {
        const policies = new InMemoryAutomationPolicyRepository()
        const approvals = new InMemoryApprovalRepository()
        assert.deepEqual({ ...new AutomationGate(policies, approvals).NotifyLimit }, { MaxInFlight: 16, DeadlineMs: 120_000 })
        assert.deepEqual({ ...new AutomationGate(policies, approvals, () => new Date(), { NotifyLimit: { MaxInFlight: 2, DeadlineMs: 50 } }).NotifyLimit }, { MaxInFlight: 2, DeadlineMs: 50 })
        for (const limit of [{ MaxInFlight: 0, DeadlineMs: 1 }, { MaxInFlight: 1, DeadlineMs: 0 }, { MaxInFlight: 1.5, DeadlineMs: 1 }, { MaxInFlight: Number.NaN, DeadlineMs: 1 }])
        {
            assert.throws(() => new AutomationGate(policies, approvals, () => new Date(), { NotifyLimit: limit }), /NotifyLimit/)
        }
    })

    it('exposes the notifier it was given, none by default', () =>
    {
        const notifier = new SilentNotifier()
        assert.equal(new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository(), () => new Date(), { Console: 'ledger', Notifier: notifier }).Notifier, notifier)
        assert.equal(new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository()).Notifier, undefined)
    })
})

describe('ApprovalNotifyError', () =>
{
    it('names the approval and the failure by name and message only, never the cause object', () =>
    {
        const cause = new TypeError('socket hang up')
        Object.assign(cause, { response: 'AUTH PLAIN c2VjcmV0', notice: 'https://admin.example.com/?approval=ap-1' })
        const error = ApprovalNotifyError.Of('ap-1', cause)
        assert.equal(error.name, 'ApprovalNotifyError')
        assert.ok(error.message.includes('ap-1'))
        assert.ok(error.message.includes('TypeError: socket hang up'))
        assert.ok(!error.message.includes('c2VjcmV0'))
        assert.equal((error as Error & { cause?: unknown }).cause, undefined)
        assert.ok(ApprovalNotifyError.Of('ap-2', 'a string').message.includes('a string'))
        const hostile = { toString: (): string => { throw new Error('boom') } }
        assert.equal(ApprovalNotifyError.Of('ap-3', hostile).message, 'approval notifier failed for approval ap-3: non-error failure')
        assert.equal(ApprovalNotifyError.Of('ap-4', { secret: 'x' }).message, 'approval notifier failed for approval ap-4: non-error failure')
    })
})
