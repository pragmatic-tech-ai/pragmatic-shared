import { S3Client } from '@aws-sdk/client-s3'
import type { IStorageProviderRegistry } from '@pragmatic-tech-ai/todl'
import { CloudflareDnsClient } from '../dns/cloudflare-dns-client.js'
import { RealCloudflareApi } from '../dns/real-cloudflare-api.js'
import type { ICloudflareApi } from '../dns/cloudflare-api.js'
import { R2StorageProviderRegistry } from '../storage/r2-storage-provider-registry.js'

export interface ICloudflareCloudBackendsConfig
{
    /** Cloudflare account id — used to derive the R2 S3 endpoint when one is not given explicitly. */
    r2AccountId: string
    r2Bucket: string
    r2Prefix?: string
    r2AccessKeyId: string
    r2SecretAccessKey: string
    /** Overrides the derived `https://<account>.r2.cloudflarestorage.com` endpoint (tests, jurisdiction-pinned R2). */
    r2Endpoint?: string
    /** API token for the DNS capability (Zone:Read + DNS:Edit). Omit to run storage-only. */
    cloudflareApiToken?: string
    /** Overrides the public Cloudflare API base (tests). */
    cloudflareApiBaseUrl?: string
}

/** Injectable SDK/transport construction (defaults build the real clients). */
export interface ICloudflareCloudBackendsFactories
{
    CreateS3Client(config: ICloudflareCloudBackendsConfig): S3Client
    CreateDnsApi(config: ICloudflareCloudBackendsConfig): ICloudflareApi
}

/**
 * Cloudflare-backed platform capabilities, assembled from config:
 * - **Storage**: an IStorageProviderRegistry over Cloudflare R2 (the OCI-registry blob backend, $0 egress),
 *   via R2's S3-compatible API.
 * - **Dns**: a CloudflareDnsClient over the Cloudflare v4 API (zones and records).
 *
 * Unlike the AWS/GCP/Azure backends, Cloudflare is NOT a managed-Postgres or secret-manager provider in this
 * architecture, so this bundle intentionally exposes no SQL session or secret store — those stay on the
 * provider that hosts the control-plane database. Cloudflare rides alongside for object storage and DNS.
 */
export class CloudflareCloudBackends
{
    private static readonly R2Region = 'auto'
    private static readonly MissingDnsToken = 'DNS access requires cloudflareApiToken'

    private static readonly DefaultFactories: ICloudflareCloudBackendsFactories = {
        CreateS3Client: config => new S3Client({
            region: CloudflareCloudBackends.R2Region,
            endpoint: CloudflareCloudBackends.R2EndpointFor(config),
            credentials: { accessKeyId: config.r2AccessKeyId, secretAccessKey: config.r2SecretAccessKey }
        }),
        CreateDnsApi: config => new RealCloudflareApi(
            CloudflareCloudBackends.RequireToken(config), config.cloudflareApiBaseUrl)
    }

    private constructor(
        public readonly Storage: IStorageProviderRegistry,
        public readonly Dns: CloudflareDnsClient)
    {
    }

    public static Create(
        config: ICloudflareCloudBackendsConfig,
        factories: ICloudflareCloudBackendsFactories = CloudflareCloudBackends.DefaultFactories): CloudflareCloudBackends
    {
        const storage = new R2StorageProviderRegistry(
            factories.CreateS3Client(config), config.r2Bucket, config.r2Prefix ?? '')
        const dns = new CloudflareDnsClient(factories.CreateDnsApi(config))
        return new CloudflareCloudBackends(storage, dns)
    }

    /** No pooled resource to release (the S3 client is stateless and DNS is request-per-call); present for
     *  parity with the AWS/GCP/Azure backends' disposable lifecycle. */
    public Dispose(): Promise<void>
    {
        return Promise.resolve()
    }

    private static R2EndpointFor(config: ICloudflareCloudBackendsConfig): string
    {
        return config.r2Endpoint ?? `https://${config.r2AccountId}.r2.cloudflarestorage.com`
    }

    private static RequireToken(config: ICloudflareCloudBackendsConfig): string
    {
        if (config.cloudflareApiToken === undefined || config.cloudflareApiToken.length === 0)
        {
            throw new Error(CloudflareCloudBackends.MissingDnsToken)
        }
        return config.cloudflareApiToken
    }
}
