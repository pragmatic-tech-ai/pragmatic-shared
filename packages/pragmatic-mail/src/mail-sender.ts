import type { MailMessage } from './mail-message.js'

/** Sends one mail. A failure rejects (SmtpSendError for the SMTP sender); there is no retry and no outbox. */
export interface IMailSender
{
    Send(message: MailMessage): Promise<void>
}
