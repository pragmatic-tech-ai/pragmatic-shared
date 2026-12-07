/**
 * The mail address shapes this package accepts: a plain `local@domain` (dot-atom local part, a domain of at least two
 * labels, at most 254 characters), and for a sender `Display Name <local@domain>` (a plain display name: no quotes,
 * angle brackets or control characters). Deliberately narrower than RFC 5322: no quoted local parts, comments or
 * address literals, and nothing that could break a header line.
 */
export class MailAddress
{
    private static readonly MaxLength = 254
    private static readonly Plain = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/
    private static readonly Named = /^([^<>"\\\u0000-\u001f\u007f]+?)\s*<([^<>]+)>$/

    /** Whether `text` is a plain address. */
    public static IsPlain(text: string): boolean
    {
        return text.length <= MailAddress.MaxLength && MailAddress.Plain.test(text)
    }

    /** The plain address of a sender (`a@b.c` or `Name <a@b.c>`), or undefined when it is neither. */
    public static AddressOf(text: string): string | undefined
    {
        if (MailAddress.IsPlain(text))
        {
            return text
        }
        const named = MailAddress.Named.exec(text)
        if (named === null || named[1].trim().length === 0 || !MailAddress.IsPlain(named[2]))
        {
            return undefined
        }
        return named[2]
    }
}
