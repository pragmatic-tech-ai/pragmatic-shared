import { S3Client } from '@aws-sdk/client-s3'
import { RealCloudflareApi } from '../dns/real-cloudflare-api.js'
import type { ICloudflareApi } from '../dns/cloudflare-api.js'
import type { ICloudflareCloudBackendsConfig, ICloudflareCloudBackendsFactories } from '../platform/cloudflare-cloud-backends.js'

export interface ICloudflareEmulatorOptions
{
    /** R2/S3 emulator base URL, e.g. http://localhost:9000 (MinIO). */
    r2Endpoint: string
    region?: string
    /** DNS API base URL to point the real transport at (a mock Cloudflare API), when exercising DNS. */
    dnsApiBaseUrl?: string
}

/** Test helper: CloudflareCloudBackends factories that point the real S3 client at a local R2/S3 emulator
 *  and the DNS transport at a mock API base, so consumers can exercise the real backend wiring without
 *  importing the @aws-sdk client themselves. */
export class CloudflareEmulatorFactories
{
    private static readonly DefaultRegion = 'auto'

    public static ForTest(options: ICloudflareEmulatorOptions): ICloudflareCloudBackendsFactories
    {
        return {
            CreateS3Client: (config: ICloudflareCloudBackendsConfig) => new S3Client({
                endpoint: options.r2Endpoint,
                forcePathStyle: true,
                region: options.region ?? CloudflareEmulatorFactories.DefaultRegion,
                credentials: { accessKeyId: config.r2AccessKeyId, secretAccessKey: config.r2SecretAccessKey }
            }),
            CreateDnsApi: (config: ICloudflareCloudBackendsConfig): ICloudflareApi =>
                new RealCloudflareApi(config.cloudflareApiToken ?? '', options.dnsApiBaseUrl ?? config.cloudflareApiBaseUrl)
        }
    }
}
