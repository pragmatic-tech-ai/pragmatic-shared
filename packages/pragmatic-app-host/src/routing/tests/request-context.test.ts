import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { RequestContext } from '../request-context.js'
import { Readable } from 'node:stream'
import { BadRequestProblem, HttpProblem } from '../../http/http-problem.js'

class Fixture
{
    public static Context(params: Record<string, string> = {}): RequestContext
    {
        return new RequestContext({} as IncomingMessage, {} as ServerResponse, '/api/x', new Map(Object.entries(params)), new URLSearchParams('a=1'), null, '10.0.0.1', 1024)
    }
}

test('Param reads a declared parameter; an undeclared one is a programming error', () =>
{
    const context = Fixture.Context({ id: 'h1' })
    assert.equal(context.Param('id'), 'h1')
    assert.throws(() => context.Param('other'))
})

test('RequireSession is a 401 problem on a public route without a session', () =>
{
    assert.throws(() => Fixture.Context().RequireSession(), (err: unknown) => err instanceof HttpProblem && err.Status === 401)
})

test('NoteAudit sets the note the audit entry carries; the query and address are exposed', () =>
{
    const context = Fixture.Context()
    assert.equal(context.AuditNote, undefined)
    context.NoteAudit('kept 2 volumes')
    assert.equal(context.AuditNote, 'kept 2 volumes')
    assert.equal(context.Query.get('a'), '1')
    assert.equal(context.ClientAddress, '10.0.0.1')
})

class BodyFixture
{
    public static Buffered(body: string): RequestContext
    {
        return new RequestContext({} as IncomingMessage, {} as ServerResponse, '/api/x', new Map(), new URLSearchParams(), null, '10.0.0.1', 1024, Buffer.from(body))
    }

    public static Limited(body: Buffer, limit: number): RequestContext
    {
        return new RequestContext({} as IncomingMessage, {} as ServerResponse, '/api/x', new Map(), new URLSearchParams(), null, '10.0.0.1', limit, body)
    }

    public static Streamed(body: string): RequestContext
    {
        return new RequestContext(Readable.from([Buffer.from(body)]) as unknown as IncomingMessage, {} as ServerResponse, '/api/x', new Map(), new URLSearchParams(), null, '10.0.0.1', 1024)
    }
}

test('a buffered Body reads the same object the stream path would', async () =>
{
    const body = '{"a":1,"b":["x"]}'
    assert.deepEqual(await BodyFixture.Buffered(body).ReadJsonObject(), await BodyFixture.Streamed(body).ReadJsonObject())
    assert.deepEqual(await BodyFixture.Buffered(body).ReadJson(), { a: 1, b: ['x'] })
    assert.equal((await BodyFixture.Buffered('k=v&k2=w').ReadForm()).get('k2'), 'w')
})

test('a malformed buffered Body and a non-object one are distinct BadRequestProblems', async () =>
{
    await assert.rejects(BodyFixture.Buffered('{nope').ReadJsonObject(), (err: unknown) => err instanceof BadRequestProblem && err.message === BadRequestProblem.InvalidJsonMessage)
    await assert.rejects(BodyFixture.Buffered('{nope').ReadJson(), (err: unknown) => err instanceof BadRequestProblem && err.message === BadRequestProblem.InvalidJsonMessage)
    await assert.rejects(BodyFixture.Buffered('[1]').ReadJsonObject(), (err: unknown) => err instanceof BadRequestProblem && err.message === BadRequestProblem.ObjectRequiredMessage)
})

test('an empty buffered Body is still buffered: ReadJson is undefined and ReadJsonObject is refused', async () =>
{
    const empty = BodyFixture.Limited(Buffer.alloc(0), 1024)
    assert.equal(await empty.ReadJson(), undefined)
    await assert.rejects(empty.ReadJsonObject(), (err: unknown) => err instanceof BadRequestProblem && err.message === BadRequestProblem.ObjectRequiredMessage)
})

test('the buffered path does not apply BodyLimit; the gate pre-reads under its own limit', async () =>
{
    const context = BodyFixture.Limited(Buffer.from('{"big":"value-longer-than-one-byte"}'), 1)
    assert.deepEqual(await context.ReadJsonObject(), { big: 'value-longer-than-one-byte' })
})

test('NoteAudit appends: two notes join with a semicolon', () =>
{
    const context = Fixture.Context()
    context.NoteAudit('first')
    context.NoteAudit('second')
    assert.equal(context.AuditNote, 'first; second')
})
