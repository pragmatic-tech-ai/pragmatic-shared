import { CloudflareApiError, CloudflareHttpMethod } from '../dns/cloudflare-api.js'
import type { ICloudflareApi, ICloudflareResult } from '../dns/cloudflare-api.js'

interface IStoredRecord
{
    id: string
    type: string
    name: string
    content: string
    ttl: number
    proxied: boolean
}

/** Network-free double of the Cloudflare v4 API surface CloudflareDnsClient uses. Interprets the REST paths
 *  (`/zones`, `/zones/{id}/dns_records`, `.../dns_records/{rid}`) against in-memory state. Seed zones via the
 *  constructor; records start empty. One page per response. */
export class FakeCloudflareApi implements ICloudflareApi
{
    private static readonly ZoneNotFound = 1001
    private static readonly RecordNotFound = 1002
    private static readonly BadPath = 1003

    private readonly zones: ReadonlyArray<{ id: string, name: string }>
    private readonly records = new Map<string, IStoredRecord[]>()
    private nextId = 1

    public constructor(zones: ReadonlyArray<{ id: string, name: string }> = [])
    {
        this.zones = zones
        for (const zone of zones)
        {
            this.records.set(zone.id, [])
        }
    }

    /** The records currently stored in a zone, for assertions. */
    public RecordsIn(zoneId: string): readonly IStoredRecord[]
    {
        return this.records.get(zoneId) ?? []
    }

    public Send<T>(method: CloudflareHttpMethod, path: string, body?: unknown): Promise<ICloudflareResult<T>>
    {
        const [rawPath, query] = path.split('?', 2)
        const segments = rawPath.split('/').filter(s => s.length > 0)
        const params = new URLSearchParams(query ?? '')
        if (segments.length === 1 && segments[0] === 'zones')
        {
            return this.Ok(this.ListZones(params.get('name')) as T)
        }
        if (segments.length >= 3 && segments[0] === 'zones' && segments[2] === 'dns_records')
        {
            return this.HandleRecords<T>(method, segments, params, body)
        }
        return this.Fail(FakeCloudflareApi.BadPath, 'unexpected path ' + rawPath)
    }

    private HandleRecords<T>(method: CloudflareHttpMethod, segments: string[], params: URLSearchParams, body: unknown): Promise<ICloudflareResult<T>>
    {
        const zoneId = decodeURIComponent(segments[1])
        const zoneRecords = this.records.get(zoneId)
        if (zoneRecords === undefined)
        {
            return this.Fail(FakeCloudflareApi.ZoneNotFound, 'zone not found ' + zoneId)
        }
        if (segments.length === 3)
        {
            if (method === CloudflareHttpMethod.Get)
            {
                const name = params.get('name')
                const filtered = name === null ? zoneRecords : zoneRecords.filter(r => r.name === name)
                return this.Ok(filtered.map(r => ({ ...r })) as T)
            }
            if (method === CloudflareHttpMethod.Post)
            {
                const created = this.Store(zoneRecords, body)
                return this.Ok({ ...created } as T)
            }
        }
        if (segments.length === 4)
        {
            const recordId = decodeURIComponent(segments[3])
            const index = zoneRecords.findIndex(r => r.id === recordId)
            if (index === -1)
            {
                return this.Fail(FakeCloudflareApi.RecordNotFound, 'record not found ' + recordId)
            }
            if (method === CloudflareHttpMethod.Put)
            {
                const updated = { ...this.FromBody(body), id: recordId }
                zoneRecords[index] = updated
                return this.Ok({ ...updated } as T)
            }
            if (method === CloudflareHttpMethod.Delete)
            {
                zoneRecords.splice(index, 1)
                return this.Ok({ id: recordId } as T)
            }
        }
        return this.Fail(FakeCloudflareApi.BadPath, 'unexpected record path')
    }

    private ListZones(name: string | null): Array<{ id: string, name: string }>
    {
        const matched = name === null ? this.zones : this.zones.filter(z => z.name === name)
        return matched.map(z => ({ id: z.id, name: z.name }))
    }

    private Store(zoneRecords: IStoredRecord[], body: unknown): IStoredRecord
    {
        const created = { ...this.FromBody(body), id: 'rec-' + String(this.nextId++) }
        zoneRecords.push(created)
        return created
    }

    private FromBody(body: unknown): IStoredRecord
    {
        const b = body as { type: string, name: string, content: string, ttl?: number, proxied?: boolean }
        return { id: '', type: b.type, name: b.name, content: b.content, ttl: b.ttl ?? 1, proxied: b.proxied ?? false }
    }

    private Ok<T>(result: T): Promise<ICloudflareResult<T>>
    {
        return Promise.resolve({ Result: result, TotalPages: 1 })
    }

    private Fail<T>(code: number, message: string): Promise<ICloudflareResult<T>>
    {
        return Promise.reject(new CloudflareApiError(message, 400, code))
    }
}
