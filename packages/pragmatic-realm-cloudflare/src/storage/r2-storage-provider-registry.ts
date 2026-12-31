import type { S3Client } from '@aws-sdk/client-s3'
import type { IStorageProviderRegistry } from '@pragmatic-tech-ai/todl'
import type { IStorage } from '@pragmatic-tech-ai/todl-runtime'
import { R2ObjectStore } from './r2-object-store.js'
import { RealR2Bucket } from './real-r2-bucket.js'

/** Cloudflare R2 storage provider registry: one R2ObjectStore per location, each isolated under its own
 *  object-key prefix (`basePrefix/location/`) within a single R2 bucket. A repeated location returns the
 *  cached store. Mirrors S3StorageProviderRegistry. */
export class R2StorageProviderRegistry implements IStorageProviderRegistry
{
    private static readonly Separator = '/'
    private static readonly RootScheme = 'r2://'

    private readonly stores = new Map<string, R2ObjectStore>()
    private readonly client: S3Client
    private readonly bucketName: string
    private readonly basePrefix: string

    public constructor(client: S3Client, bucketName: string, basePrefix: string)
    {
        this.client = client
        this.bucketName = bucketName
        this.basePrefix = basePrefix
    }

    public CreateStorage(location: string): IStorage
    {
        const existing = this.stores.get(location)
        if (existing !== undefined)
        {
            return existing
        }
        const prefix = this.PrefixFor(location)
        const created = new R2ObjectStore(
            new RealR2Bucket(this.client, this.bucketName, prefix),
            this.RootDescriptor(prefix))
        this.stores.set(location, created)
        return created
    }

    private PrefixFor(location: string): string
    {
        const sep = R2StorageProviderRegistry.Separator
        const parts = [this.basePrefix, location].join(sep).split(sep).filter(p => p.length > 0)
        return parts.length === 0 ? '' : parts.join(sep) + sep
    }

    private RootDescriptor(prefix: string): string
    {
        return R2StorageProviderRegistry.RootScheme + this.bucketName + R2StorageProviderRegistry.Separator + prefix
    }
}
