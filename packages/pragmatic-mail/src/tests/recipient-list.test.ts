import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { RecipientList } from '../recipient-list.js'

describe('RecipientList', () =>
{
    it('parses a comma- or whitespace-separated list', () =>
    {
        assert.deepEqual(RecipientList.Parse('a@example.com, b@example.org\n c@example.net\tD@example.com').Addresses, ['a@example.com', 'b@example.org', 'c@example.net', 'D@example.com'])
        assert.deepEqual(RecipientList.Parse(' ,owner@example.com, ').Addresses, ['owner@example.com'])
    })

    it('collapses duplicates case-insensitively, keeping the first spelling', () =>
    {
        assert.deepEqual(RecipientList.Parse('Owner@Example.com owner@example.com,OWNER@EXAMPLE.COM b@example.com').Addresses, ['Owner@Example.com', 'b@example.com'])
    })

    it('refuses an empty list', () =>
    {
        for (const raw of ['', '   ', ',', ' , \n '])
        {
            assert.throws(() => RecipientList.Parse(raw), /empty/, JSON.stringify(raw))
        }
    })

    it('refuses a malformed address naming its 1-based position, not the list', () =>
    {
        const secretish = 'ceo@example.com'
        const cases: [string, number][] = [
            ['a@example.com, not-an-address', 2],
            ['bad@, a@example.com', 1],
            ['a@example.com b@example.com <c@example.com>', 3],
            ['a@example.com,x@y', 2],
            [secretish + ' "quoted"@example.com', 2],
        ]
        for (const [raw, position] of cases)
        {
            assert.throws(() => RecipientList.Parse(raw), (err: Error) =>
            {
                assert.ok(err.message.includes('position ' + position), err.message)
                assert.ok(!err.message.includes(secretish), err.message)
                assert.ok(!err.message.includes('a@example.com'), err.message)
                return true
            }, raw)
        }
    })

    it('is frozen', () =>
    {
        const list = RecipientList.Parse('a@example.com')
        assert.ok(Object.isFrozen(list))
        assert.ok(Object.isFrozen(list.Addresses))
    })
})
