/**
 * The per-approval console link: `<base>/?approval=<id>`. It carries no authority: the id is the approval's own, and
 * opening it still needs a human resolver session to approve or refuse. The base is the console's absolute https URL
 * (http only on a loopback host, for local development) with no query, fragment or credentials, validated once here.
 */
export class AutomationLinks
{
    /** The page query parameter the console's shell reads the approval id from. */
    public static readonly QueryParam = 'approval'

    private static readonly Https = 'https:'
    private static readonly Http = 'http:'
    private static readonly LoopbackHosts: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]'])
    private static readonly Slash = '/'
    private static readonly QueryMark = '?'
    private static readonly FragmentMark = '#'
    private static readonly QueryPrefix = '/?' + AutomationLinks.QueryParam + '='
    private static readonly NotAbsoluteMessage = 'AutomationLinks: the console base must be an absolute URL: '
    private static readonly NotHttpsMessage = 'AutomationLinks: the console base must be https (http only on a loopback host): '
    private static readonly QueryOrFragmentMessage = 'AutomationLinks: the console base must carry no query or fragment: '
    private static readonly CredentialsMessage = 'AutomationLinks: the console base must carry no credentials'

    private readonly base: string

    public constructor(base: string)
    {
        const K = AutomationLinks
        let url: URL
        try
        {
            url = new URL(base)
        }
        catch
        {
            throw new Error(K.NotAbsoluteMessage + JSON.stringify(base))
        }
        if (url.username !== '' || url.password !== '')
        {
            throw new Error(K.CredentialsMessage)
        }
        const loopbackHttp = url.protocol === K.Http && K.LoopbackHosts.has(url.hostname)
        if (url.protocol !== K.Https && !loopbackHttp)
        {
            throw new Error(K.NotHttpsMessage + JSON.stringify(base))
        }
        if (base.includes(K.QueryMark) || base.includes(K.FragmentMark))
        {
            throw new Error(K.QueryOrFragmentMessage + JSON.stringify(base))
        }
        let path = url.pathname
        while (path.endsWith(K.Slash))
        {
            path = path.slice(0, -1)
        }
        this.base = url.origin + path
    }

    /** The console link that opens this approval. */
    public For(approvalId: string): string
    {
        return this.base + AutomationLinks.QueryPrefix + encodeURIComponent(approvalId)
    }
}
