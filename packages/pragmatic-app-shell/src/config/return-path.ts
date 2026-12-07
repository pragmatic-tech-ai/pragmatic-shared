/**
 * The shell's copy of the host's `ReturnPathPolicy.IsPlain` (pragmatic-app-host, oidc/return-path-policy.ts): a plain
 * path on the own origin, with an optional query. It starts with one `/` and holds no scheme, backslash, dot segment,
 * encoded slash, backslash or dot, fragment, whitespace or control character, and is at most 2048 characters. The shell
 * sends a sign-in `return` only when this admits it, so it never sends one the host would refuse. Kept in step with the
 * host by the workspace's parity test (tools/tests/return-path-parity.test.ts).
 */
export class ReturnPath
{
    private static readonly MaxLength = 2048
    private static readonly Slash = '/'
    private static readonly Base = 'https://return-path.invalid'
    private static readonly Forbidden = /[\\#\s\u0000-\u001f\u007f]|%2f|%5c|%2e/i

    public static IsPlain(raw: string): boolean
    {
        const R = ReturnPath
        if (raw.length === 0 || raw.length > R.MaxLength || !raw.startsWith(R.Slash) || raw.startsWith(R.Slash + R.Slash) || R.Forbidden.test(raw))
        {
            return false
        }
        let url: URL
        try
        {
            url = new URL(raw, R.Base)
        }
        catch
        {
            return false
        }
        return url.origin === R.Base && url.pathname + url.search === raw
    }
}
