/** A sender: the plain address and, when given, the display name. */
export class MailSenderAddress
{
    public constructor(public readonly Address: string, public readonly Name: string | undefined)
    {
        Object.freeze(this)
    }
}

/**
 * The mail address shapes this package accepts: a plain `local@domain` (dot-atom local part, a domain of at least two
 * labels, at most 254 characters), and for a sender `Display Name <local@domain>` (a plain display name: no quotes,
 * angle brackets, backslash, `:`, `;`, `,`, `@` or control characters, so it can be neither group syntax nor read as
 * an address). Deliberately narrower than RFC 5322: no quoted local parts, comments or address literals, and nothing
 * that could break a header line.
 */
export class MailAddress
{
    private static readonly MaxLength = 254
    private static readonly MaxNameLength = 128
    private static readonly Plain = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/
    private static readonly Named = /^([^<>"\\:;,@\u0000-\u001f\u007f]+?)\s*<([^<>]+)>$/

    /** Whether `text` is a plain address. */
    public static IsPlain(text: string): boolean
    {
        return text.length <= MailAddress.MaxLength && MailAddress.Plain.test(text)
    }

    /** The sender `text` names (`a@b.c` or `Name <a@b.c>`), or undefined when it is neither. */
    public static SenderOf(text: string): MailSenderAddress | undefined
    {
        if (MailAddress.IsPlain(text))
        {
            return new MailSenderAddress(text, undefined)
        }
        const named = MailAddress.Named.exec(text)
        if (named === null)
        {
            return undefined
        }
        const name = named[1].trim()
        if (name.length === 0 || name.length > MailAddress.MaxNameLength || !MailAddress.IsPlain(named[2]))
        {
            return undefined
        }
        return new MailSenderAddress(named[2], name)
    }
}
