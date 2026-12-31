import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { S3Client } from '@aws-sdk/client-s3'
import { CloudflareCloudBackends } from '../cloudflare-cloud-backends.js'
import type { ICloudflareCloudBackendsConfig, ICloudflareCloudBackendsFactories } from '../cloudflare-cloud-backends.js'
import { FakeS3Client } from '../../testing/fake-s3-client.js'
import { FakeCloudflareApi } from '../../testing/fake-cloudflare-api.js'

class Harness
{
    public readonly Sdk = new FakeS3Client()
    public readonly Api = new FakeCloudflareApi([{ id: 'zone-1', name: 'example.com' }])

    public Factories(): ICloudflareCloudBackendsFactories
    {
        return {
            CreateS3Client: () => this.Sdk as unknown as S3Client,
            CreateDnsApi: () => this.Api
        }
    }
}

const BaseConfig: ICloudflareCloudBackendsConfig = {
    r2AccountId: 'acct',
    r2Bucket: 'blobs',
    r2Prefix: 'base',
    r2AccessKeyId: 'k',
    r2SecretAccessKey: 's'
}

test('Storage writes through to R2 under the configured prefix', async () =>
{
    const h = new Harness()
    const backends = CloudflareCloudBackends.Create(BaseConfig, h.Factories())
    const store = backends.Storage.CreateStorage('tenant-a')
    await store.WriteText('note.txt', 'hi')
    assert.ok(h.Sdk.Objects.has('base/tenant-a/note.txt'))
})

test('Dns resolves zones through the injected transport', async () =>
{
    const h = new Harness()
    const backends = CloudflareCloudBackends.Create(BaseConfig, h.Factories())
    assert.equal(await backends.Dns.FindZoneId('example.com'), 'zone-1')
})

test('Dispose resolves (no pooled resource to release)', async () =>
{
    const h = new Harness()
    const backends = CloudflareCloudBackends.Create(BaseConfig, h.Factories())
    await backends.Dispose()
})

test('the default DNS transport requires an API token', () =>
{
    assert.throws(() => CloudflareCloudBackends.Create(BaseConfig), /cloudflareApiToken/)
})
