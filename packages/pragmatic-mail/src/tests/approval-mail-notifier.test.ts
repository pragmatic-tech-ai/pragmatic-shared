import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ApprovalNotice } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ApprovalMailNotifier } from '../approval-mail-notifier.js'
import type { IMailSender } from '../mail-sender.js'
import type { MailMessage } from '../mail-message.js'
import { RecipientList } from '../recipient-list.js'

class RecordingSender implements IMailSender
{
    public readonly Sent: MailMessage[] = []

    public constructor(private readonly failure: Error | undefined = undefined)
    {
    }

    public async Send(message: MailMessage): Promise<void>
    {
        this.Sent.push(message)
        if (this.failure !== undefined)
        {
            throw this.failure
        }
    }
}

class NoticeKit
{
    public static readonly Submitted = new Date('2026-12-07T10:00:00.000Z')
    public static readonly Expires = new Date('2026-12-08T10:00:00.000Z')
    public static readonly Link = 'https://admin.example.com/?approval=ap-1'

    public static Notice(): ApprovalNotice
    {
        return new ApprovalNotice('ap-1', 'platform.tenant.create', 'coordinator', NoticeKit.Submitted, NoticeKit.Expires, NoticeKit.Link, 'platform')
    }

    public static NoLink(): ApprovalNotice
    {
        return new ApprovalNotice('ap-1', 'platform.tenant.create', 'coordinator', NoticeKit.Submitted, NoticeKit.Expires, undefined, 'platform')
    }
}

describe('ApprovalMailNotifier', () =>
{
    it('mails every recipient the action, agent, dates, console and link', async () =>
    {
        const sender = new RecordingSender()
        await new ApprovalMailNotifier(sender, RecipientList.Parse('owner@example.com, ops@example.com'), 'Platform Admin').Queued(NoticeKit.Notice())
        assert.equal(sender.Sent.length, 1)
        const message = sender.Sent[0]
        assert.deepEqual(message.To, ['owner@example.com', 'ops@example.com'])
        assert.equal(message.Subject, 'Approval needed: platform.tenant.create')
        for (const expected of ['platform.tenant.create', 'coordinator', 'Platform Admin', '2026-12-07T10:00:00.000Z', '2026-12-08T10:00:00.000Z', '2026-12-07 10:00:00 UTC', '2026-12-08 10:00:00 UTC', 'Open: ' + NoticeKit.Link])
        {
            assert.ok(message.Text.includes(expected), expected)
        }
    })

    it('never carries the preview, method or path', async () =>
    {
        const sender = new RecordingSender()
        await new ApprovalMailNotifier(sender, RecipientList.Parse('owner@example.com'), 'Tenant Admin').Queued(NoticeKit.Notice())
        const text = sender.Sent[0].Subject + '\n' + sender.Sent[0].Text
        for (const absent of ['preview', 'POST', '/api/'])
        {
            assert.ok(!text.includes(absent), absent)
        }
    })

    it('points at the Approvals section when there is no link', async () =>
    {
        const sender = new RecordingSender()
        await new ApprovalMailNotifier(sender, RecipientList.Parse('owner@example.com'), 'Clients Ledger').Queued(NoticeKit.NoLink())
        assert.ok(sender.Sent[0].Text.includes("Open the console's Approvals section."))
        assert.ok(!sender.Sent[0].Text.includes('Open: '))
    })

    it('lets a send failure reach the host (which logs it)', async () =>
    {
        const notifier = new ApprovalMailNotifier(new RecordingSender(new Error('down')), RecipientList.Parse('owner@example.com'), 'Platform Admin')
        await assert.rejects(notifier.Queued(NoticeKit.Notice()), /down/)
    })

    it('refuses an empty or multi-line console title', () =>
    {
        for (const title of ['', '  ', 'Platform\r\nBcc: x@example.com'])
        {
            assert.throws(() => new ApprovalMailNotifier(new RecordingSender(), RecipientList.Parse('owner@example.com'), title), Error, title)
        }
    })
})
