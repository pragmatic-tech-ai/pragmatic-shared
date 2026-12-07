import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ReturnPathPolicy } from '../../packages/pragmatic-app-host/src/oidc/return-path-policy.js'
import { ReturnPath } from '../../packages/pragmatic-app-shell/src/config/return-path.js'
import { DeepLink } from '../../packages/pragmatic-app-shell/src/config/deep-link.js'

/** Paths on both sides of the host's return policy: the shell's copy must agree on every one. */
class ReturnPathCorpus
{
    public static readonly Paths: readonly string[] = [
        '/', '/?approval=abc', '/console/?approval=abc', '/a/b?x=1&y=2', '/a?x=%zz', '/a?x=%2f', '/register/step-2',
        '', 'x', '//evil.com', '//evil.com/?approval=abc', '/\\evil.com', '/\\\\evil.com', 'https://evil.com/', 'javascript:alert(1)',
        '/a#f', '/a?x=1#f', '/?approval=abc#x', '/a%2fb', '/a%2Fb/?approval=abc', '/a%5cb', '/a%5Cb', '/%2e', '/%2E%2E/x',
        '/a/../b', '/a/./b', '/..', '/.', '/a b', '/a\tb', '/a\r\nb', '/a\u0000', '/a\u007f', '/aé', '/a%C3%A9', '/' + 'a'.repeat(2047),
        '/' + 'a'.repeat(2048), '/?approval=' + 'a'.repeat(128), '/a?b?c', '/a;b', '/a@b', '/a:b', '/~user/', '/a?x=\\', '/a?x=\\evil', '/?approval=a\\b', '/a?x=%5c',
    ]
}

describe('return path parity (app-shell ReturnPath vs app-host ReturnPathPolicy)', () =>
{
    it('the shell admits exactly the paths the host admits as plain', () =>
    {
        for (const path of ReturnPathCorpus.Paths)
        {
            assert.equal(ReturnPath.IsPlain(path), ReturnPathPolicy.IsPlain(path), JSON.stringify(path))
        }
    })

    it('every return a deep link yields is one the host admits under the root prefix', () =>
    {
        const host = new ReturnPathPolicy(['/'])
        const link = DeepLink.Of('?approval=abc') as DeepLink
        for (const page of ReturnPathCorpus.Paths)
        {
            const returnTo = link.ReturnPath(page)
            if (returnTo !== undefined)
            {
                assert.equal(host.Admit(returnTo), returnTo, JSON.stringify(page))
            }
        }
    })
})
