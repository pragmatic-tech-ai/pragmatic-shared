import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AppShellConfig } from '../app-shell-config.js'
import { DeepLink } from '../deep-link.js'

describe('AppShellConfig.DeepLinkOf', () =>
{
    it('reads an approval id of the approval-id shape', () =>
    {
        assert.equal(AppShellConfig.DeepLinkOf('?approval=abc')?.ApprovalId, 'abc')
        assert.equal(AppShellConfig.DeepLinkOf('approval=Zx_9-Q')?.ApprovalId, 'Zx_9-Q')
        assert.equal(AppShellConfig.DeepLinkOf('?tab=1&approval=' + 'a'.repeat(128))?.ApprovalId, 'a'.repeat(128))
        assert.ok(AppShellConfig.DeepLinkOf('?approval=abc') instanceof DeepLink)
    })

    it('ignores anything else: absent, empty, crafted, oversized or repeated', () =>
    {
        const crafted = [
            '', '?', '?other=1', '?approval=', '?approval=//evil.com', '?approval=%2F%2Fevil.com', '?approval=a%0D%0ALocation:%20x',
            '?approval=a%0d%0a', '?approval=' + 'a'.repeat(129), '?approval=' + 'a'.repeat(10_000), '?approval=a.b', '?approval=a%2fb',
            '?approval=a b', '?approval=a+b', '?approval=%00', '?approval=a#frag', '?approval=../x', '?approval=https://evil.com',
            '?approval=abc&approval=def',
        ]
        for (const search of crafted)
        {
            assert.equal(AppShellConfig.DeepLinkOf(search), undefined, search)
        }
    })

    it('is frozen', () =>
    {
        assert.ok(Object.isFrozen(AppShellConfig.DeepLinkOf('?approval=abc')))
    })
})

describe('DeepLink.ReturnPath', () =>
{
    const link = AppShellConfig.DeepLinkOf('?approval=abc') as DeepLink

    it('is the page path with only the approval query', () =>
    {
        assert.equal(link.ReturnPath('/'), '/?approval=abc')
        assert.equal(link.ReturnPath('/cabinet/'), '/cabinet/?approval=abc')
        assert.equal(link.ReturnPath('/cabinet/tenants'), '/cabinet/tenants?approval=abc')
    })

    it('gives no return for a page path the host would refuse', () =>
    {
        for (const path of ['', 'relative', '//evil.com/', '/a%2fb/', '/a%2Fb', '/a%5cb', '/%2e%2e/', '/a/../b', '/a/./b', '/a\\b', '/a b', '/a#b', '/a\r\nb', '/' + 'a'.repeat(2048)])
        {
            assert.equal(link.ReturnPath(path), undefined, JSON.stringify(path))
        }
    })
})

describe('AppShellConfig.IsReturnPath', () =>
{
    it('admits a plain own-origin path with a query, as the host ReturnPathPolicy does', () =>
    {
        for (const path of ['/', '/?approval=abc', '/console/?approval=abc', '/a/b?x=1&y=2', '/a?x=%zz'])
        {
            assert.equal(AppShellConfig.IsReturnPath(path), true, path)
        }
    })

    it('refuses what the host refuses', () =>
    {
        for (const path of ['', 'x', '//evil.com', '/\\evil.com', '/a?x=\\', '/a?x=\\evil', 'https://evil.com/', '/a#f', '/a?x=1#f', '/a%2fb', '/a%5Cb', '/%2E', '/a/../b', '/a/./b', '/a b', '/a\tb', '/a\u0000', '/' + 'a'.repeat(2048)])
        {
            assert.equal(AppShellConfig.IsReturnPath(path), false, JSON.stringify(path))
        }
    })
})
