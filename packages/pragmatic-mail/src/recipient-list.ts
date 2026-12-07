import { MailAddress } from './mail-address.js'

/**
 * The configured notification recipients: an explicit address list (never derived from roles), comma or whitespace
 * separated. Construction refuses an empty list (notifications to nobody would be a silent loose tail) and a malformed
 * address, naming only its 1-based position (not the list); duplicates collapse case-insensitively, the first spelling
 * kept. Frozen.
 */
export class RecipientList
{
    private static readonly Separators = /[\s,]+/
    private static readonly EmptyMessage = 'RecipientList: the recipient list is empty'
    private static readonly BadAddressMessage = 'RecipientList: the address at position '
    private static readonly BadAddressSuffix = ' is not a plain mail address'

    public readonly Addresses: readonly string[]

    private constructor(addresses: readonly string[])
    {
        this.Addresses = Object.freeze([...addresses])
        Object.freeze(this)
    }

    public static Parse(raw: string): RecipientList
    {
        const K = RecipientList
        const tokens = raw.split(K.Separators).filter(token => token.length > 0)
        if (tokens.length === 0)
        {
            throw new Error(K.EmptyMessage)
        }
        const seen = new Set<string>()
        const addresses: string[] = []
        tokens.forEach((token, index) =>
        {
            if (!MailAddress.IsPlain(token))
            {
                throw new Error(K.BadAddressMessage + (index + 1) + K.BadAddressSuffix)
            }
            const key = token.toLowerCase()
            if (!seen.has(key))
            {
                seen.add(key)
                addresses.push(token)
            }
        })
        return new RecipientList(addresses)
    }
}
