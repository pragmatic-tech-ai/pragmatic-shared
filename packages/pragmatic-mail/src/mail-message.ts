import { MailAddress } from './mail-address.js'

/** One plain-text mail (no HTML): recipients, a single-line subject and the body. Validated and frozen. */
export class MailMessage
{
    private static readonly LineBreak = /[\r\n]/
    private static readonly NoRecipientMessage = 'MailMessage: at least one recipient is required'
    private static readonly BadRecipientMessage = 'MailMessage: recipient at position '
    private static readonly BadRecipientSuffix = ' is not a plain mail address'
    private static readonly BadSubjectMessage = 'MailMessage: the subject must be one non-empty line'

    public readonly To: readonly string[]

    public constructor(to: readonly string[], public readonly Subject: string, public readonly Text: string)
    {
        const K = MailMessage
        if (to.length === 0)
        {
            throw new Error(K.NoRecipientMessage)
        }
        to.forEach((address, index) =>
        {
            if (!MailAddress.IsPlain(address))
            {
                throw new Error(K.BadRecipientMessage + (index + 1) + K.BadRecipientSuffix)
            }
        })
        if (Subject.trim().length === 0 || K.LineBreak.test(Subject))
        {
            throw new Error(K.BadSubjectMessage)
        }
        this.To = Object.freeze([...to])
        Object.freeze(this)
    }
}
