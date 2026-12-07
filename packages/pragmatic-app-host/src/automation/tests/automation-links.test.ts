import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AutomationLinks } from '../automation-links.js'

describe('AutomationLinks', () =>
{
    it('builds <base>/?approval=<id> for an https base', () =>
    {
        assert.equal(new AutomationLinks('https://admin.example.com').For('abc_DEF-1'), 'https://admin.example.com/?approval=abc_DEF-1')
    })

    it('strips a trailing slash and keeps a base path', () =>
    {
        assert.equal(new AutomationLinks('https://admin.example.com/').For('a'), 'https://admin.example.com/?approval=a')
        assert.equal(new AutomationLinks('https://example.com/console/').For('a'), 'https://example.com/console/?approval=a')
        assert.equal(new AutomationLinks('https://example.com/console').For('a'), 'https://example.com/console/?approval=a')
    })

    it('URL-encodes the id', () =>
    {
        assert.equal(new AutomationLinks('https://x.example').For('a b&c=/#?'), 'https://x.example/?approval=a%20b%26c%3D%2F%23%3F')
    })

    it('allows http only for a loopback host', () =>
    {
        assert.equal(new AutomationLinks('http://localhost:8080').For('a'), 'http://localhost:8080/?approval=a')
        assert.equal(new AutomationLinks('http://127.0.0.1:3000/').For('a'), 'http://127.0.0.1:3000/?approval=a')
        assert.equal(new AutomationLinks('http://[::1]:3000').For('a'), 'http://[::1]:3000/?approval=a')
        assert.throws(() => new AutomationLinks('http://admin.example.com'), /https/)
    })

    it('refuses a relative, non-web, query-bearing, fragment-bearing or credential-bearing base', () =>
    {
        for (const bad of ['', '/console', 'admin.example.com', 'ftp://x.example', 'javascript:alert(1)', 'https://x.example/?a=1', 'https://x.example/?', 'https://x.example/#f', 'https://x.example#', 'https://user:pw@x.example'])
        {
            assert.throws(() => new AutomationLinks(bad), Error, bad)
        }
    })

    it('names the query parameter it uses', () =>
    {
        assert.equal(AutomationLinks.QueryParam, 'approval')
    })
})
