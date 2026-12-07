import type { ApprovalNotice, IApprovalNotifier } from '@pragmatic-tech-ai/pragmatic-app-host'
import { MailMessage } from './mail-message.js'
import type { IMailSender } from './mail-sender.js'
import type { RecipientList } from './recipient-list.js'

/**
 * Mails the configured recipients when an agent's approval is queued (pragmatic-app-host's approval-queued seam). The
 * mail carries the action id, the agent, the console, when it was submitted and when it expires (UTC, readable and
 * ISO) and the console link; never the preview, method, path or body. Best effort: a failed send rejects, the host
 * logs it, and the console's badge and Approvals page stay the durable signal (no outbox, no retry).
 */
export class ApprovalMailNotifier implements IApprovalNotifier
{
    private static readonly SubjectPrefix = 'Approval needed: '
    private static readonly Intro = 'An agent is waiting for your approval in '
    private static readonly IntroEnd = '.'
    private static readonly ActionLabel = 'Action: '
    private static readonly AgentLabel = 'Agent: '
    private static readonly ConsoleLabel = 'Console: '
    private static readonly SubmittedLabel = 'Submitted: '
    private static readonly ExpiresLabel = 'Expires: '
    private static readonly OpenLabel = 'Open: '
    private static readonly NoLinkLine = "Open the console's Approvals section."
    private static readonly Outro = 'Approving needs your own sign-in; this message grants nothing. If it is not answered before it expires, the request lapses.'
    private static readonly Utc = ' UTC'
    private static readonly IsoOpen = ' ('
    private static readonly IsoClose = ')'
    private static readonly IsoDateTimeSeparator = 'T'
    private static readonly ReadableSeparator = ' '
    private static readonly SecondsEnd = 19
    private static readonly Newline = '\n'
    private static readonly LineBreak = /[\r\n]/
    private static readonly BadTitleMessage = 'ApprovalMailNotifier: the console title must be one non-empty line'

    public constructor(private readonly sender: IMailSender, private readonly recipients: RecipientList, private readonly consoleTitle: string)
    {
        if (consoleTitle.trim().length === 0 || ApprovalMailNotifier.LineBreak.test(consoleTitle))
        {
            throw new Error(ApprovalMailNotifier.BadTitleMessage)
        }
    }

    public async Queued(notice: ApprovalNotice): Promise<void>
    {
        await this.sender.Send(this.MessageFor(notice))
    }

    /** The mail for a notice: exactly the fields above, plain text. */
    public MessageFor(notice: ApprovalNotice): MailMessage
    {
        const K = ApprovalMailNotifier
        const lines = [
            K.Intro + this.consoleTitle + K.IntroEnd,
            '',
            K.ActionLabel + notice.ActionId,
            K.AgentLabel + notice.Principal,
            K.ConsoleLabel + this.consoleTitle + K.IsoOpen + notice.Console + K.IsoClose,
            K.SubmittedLabel + K.When(notice.SubmittedAt),
            K.ExpiresLabel + K.When(notice.ExpiresAt),
            '',
            notice.Link === undefined ? K.NoLinkLine : K.OpenLabel + notice.Link,
            '',
            K.Outro,
        ]
        return new MailMessage(this.recipients.Addresses, K.SubjectPrefix + K.OneLine(notice.ActionId), lines.join(K.Newline))
    }

    /** `2026-12-07 10:00:00 UTC (2026-12-07T10:00:00.000Z)`. */
    private static When(at: Date): string
    {
        const K = ApprovalMailNotifier
        const iso = at.toISOString()
        const readable = iso.slice(0, K.SecondsEnd).replace(K.IsoDateTimeSeparator, K.ReadableSeparator)
        return readable + K.Utc + K.IsoOpen + iso + K.IsoClose
    }

    /** A catalogue action id is one token; anything that would break the subject line is dropped. */
    private static OneLine(text: string): string
    {
        return text.split(/[\r\n]+/).join(ApprovalMailNotifier.ReadableSeparator)
    }
}
