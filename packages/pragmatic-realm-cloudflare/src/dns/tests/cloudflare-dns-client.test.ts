import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CloudflareDnsClient, DnsRecordType } from '../cloudflare-dns-client.js'
import { CloudflareApiError } from '../cloudflare-api.js'
import { FakeCloudflareApi } from '../../testing/fake-cloudflare-api.js'

class Fixture
{
    public readonly Api = new FakeCloudflareApi([{ id: 'zone-1', name: 'example.com' }, { id: 'zone-2', name: 'other.com' }])
    public readonly Client = new CloudflareDnsClient(this.Api)
}

test('ListZones maps every zone to the typed form', async () =>
{
    const f = new Fixture()
    assert.deepEqual(await f.Client.ListZones(), [{ Id: 'zone-1', Name: 'example.com' }, { Id: 'zone-2', Name: 'other.com' }])
})

test('FindZoneId resolves by exact domain name, undefined when absent', async () =>
{
    const f = new Fixture()
    assert.equal(await f.Client.FindZoneId('example.com'), 'zone-1')
    assert.equal(await f.Client.FindZoneId('missing.com'), undefined)
})

test('RequireZoneId throws a descriptive error when the zone is absent', async () =>
{
    const f = new Fixture()
    await assert.rejects(() => f.Client.RequireZoneId('missing.com'), /zone not found: missing\.com/)
})

test('CreateRecord stores the record and returns it with its id and defaults', async () =>
{
    const f = new Fixture()
    const created = await f.Client.CreateRecord('zone-1', { Type: DnsRecordType.A, Name: 'app.example.com', Content: '203.0.113.7' })
    assert.equal(created.Type, DnsRecordType.A)
    assert.equal(created.Name, 'app.example.com')
    assert.equal(created.Content, '203.0.113.7')
    assert.equal(created.Ttl, 1)
    assert.equal(created.Proxied, false)
    assert.equal(f.Api.RecordsIn('zone-1').length, 1)
})

test('ListRecords narrows by name', async () =>
{
    const f = new Fixture()
    await f.Client.CreateRecord('zone-1', { Type: DnsRecordType.A, Name: 'a.example.com', Content: '203.0.113.1' })
    await f.Client.CreateRecord('zone-1', { Type: DnsRecordType.Txt, Name: 'b.example.com', Content: 'v=spf1 -all' })
    const all = await f.Client.ListRecords('zone-1')
    assert.equal(all.length, 2)
    const only = await f.Client.ListRecords('zone-1', 'b.example.com')
    assert.deepEqual(only.map(r => r.Name), ['b.example.com'])
})

test('UpsertRecord creates then updates the same type-and-name record in place', async () =>
{
    const f = new Fixture()
    const first = await f.Client.UpsertRecord('zone-1', { Type: DnsRecordType.Cname, Name: 'www.example.com', Content: 'example.com', Proxied: true })
    const second = await f.Client.UpsertRecord('zone-1', { Type: DnsRecordType.Cname, Name: 'www.example.com', Content: 'edge.example.com', Proxied: true })
    assert.equal(first.Id, second.Id)
    assert.equal(f.Api.RecordsIn('zone-1').length, 1)
    assert.equal(f.Api.RecordsIn('zone-1')[0].content, 'edge.example.com')
    assert.equal(second.Proxied, true)
})

test('UpdateRecord replaces a record by id', async () =>
{
    const f = new Fixture()
    const created = await f.Client.CreateRecord('zone-1', { Type: DnsRecordType.A, Name: 'app.example.com', Content: '203.0.113.7' })
    const updated = await f.Client.UpdateRecord('zone-1', created.Id, { Type: DnsRecordType.A, Name: 'app.example.com', Content: '203.0.113.8', Ttl: 300 })
    assert.equal(updated.Content, '203.0.113.8')
    assert.equal(updated.Ttl, 300)
    assert.equal(f.Api.RecordsIn('zone-1').length, 1)
})

test('DeleteRecordByName removes a matching record and reports whether one was removed', async () =>
{
    const f = new Fixture()
    await f.Client.CreateRecord('zone-1', { Type: DnsRecordType.A, Name: 'app.example.com', Content: '203.0.113.7' })
    assert.equal(await f.Client.DeleteRecordByName('zone-1', DnsRecordType.A, 'app.example.com'), true)
    assert.equal(await f.Client.DeleteRecordByName('zone-1', DnsRecordType.A, 'app.example.com'), false)
    assert.equal(f.Api.RecordsIn('zone-1').length, 0)
})

test('an operation against an unknown zone surfaces the API error', async () =>
{
    const f = new Fixture()
    await assert.rejects(
        () => f.Client.CreateRecord('zone-missing', { Type: DnsRecordType.A, Name: 'x.example.com', Content: '203.0.113.7' }),
        (e: unknown) => e instanceof CloudflareApiError && e.Code === 1001)
})
