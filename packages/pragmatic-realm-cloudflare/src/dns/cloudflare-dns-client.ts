import { CloudflareHttpMethod } from './cloudflare-api.js'
import type { ICloudflareApi } from './cloudflare-api.js'

/** The DNS record types the client exposes. A fixed set, so an enum rather than string literals; the values
 *  are the type tokens Cloudflare uses on the wire. */
export enum DnsRecordType
{
    A = 'A',
    Aaaa = 'AAAA',
    Cname = 'CNAME',
    Txt = 'TXT',
    Mx = 'MX',
    Ns = 'NS',
    Srv = 'SRV',
    Caa = 'CAA'
}

/** A DNS zone (a domain managed in Cloudflare). */
export interface IDnsZone
{
    readonly Id: string
    readonly Name: string
}

/** A DNS record as read back from Cloudflare. */
export interface IDnsRecord
{
    readonly Id: string
    readonly Type: DnsRecordType
    readonly Name: string
    readonly Content: string
    readonly Ttl: number
    readonly Proxied: boolean
}

/** The fields needed to create or replace a DNS record. Ttl 1 means "automatic". A proxied record is routed
 *  through Cloudflare's edge (orange-cloud); proxying is only valid for proxiable types (A/AAAA/CNAME). */
export interface IDnsRecordInput
{
    readonly Type: DnsRecordType
    readonly Name: string
    readonly Content: string
    readonly Ttl?: number
    readonly Proxied?: boolean
}

/** Raw zone/record shapes as they arrive on the wire (snake_case), decoded before mapping to the typed form. */
interface IRawZone
{
    id: string
    name: string
}

interface IRawRecord
{
    id: string
    type: string
    name: string
    content: string
    ttl: number
    proxied?: boolean
}

/** Cloudflare DNS operations over an injectable ICloudflareApi: list zones, resolve a zone by domain name,
 *  and list, create, update, delete and upsert the records in a zone. Paginated reads are walked to
 *  completion. Holds no state beyond the injected transport. */
export class CloudflareDnsClient
{
    private static readonly ZonesPath = '/zones'
    private static readonly RecordsSegment = '/dns_records'
    private static readonly PageSize = 100
    private static readonly DefaultTtl = 1
    private static readonly ZoneNotFound = 'Cloudflare DNS zone not found: '
    private static readonly UpsertNoMatch = 'no record to update'

    private readonly api: ICloudflareApi

    public constructor(api: ICloudflareApi)
    {
        this.api = api
    }

    /** Every zone the token can see. */
    public async ListZones(): Promise<readonly IDnsZone[]>
    {
        const raw = await this.Paginate<IRawZone>(CloudflareDnsClient.ZonesPath)
        return raw.map(z => ({ Id: z.id, Name: z.name }))
    }

    /** The id of the zone whose domain is `zoneName`, or undefined when the token sees no such zone. */
    public async FindZoneId(zoneName: string): Promise<string | undefined>
    {
        const path = `${CloudflareDnsClient.ZonesPath}?name=${encodeURIComponent(zoneName)}`
        const page = await this.api.Send<IRawZone[]>(CloudflareHttpMethod.Get, path)
        const match = page.Result.find(z => z.name === zoneName)
        return match?.id
    }

    /** The id of the zone whose domain is `zoneName`; throws when it is not found. */
    public async RequireZoneId(zoneName: string): Promise<string>
    {
        const id = await this.FindZoneId(zoneName)
        if (id === undefined)
        {
            throw new Error(CloudflareDnsClient.ZoneNotFound + zoneName)
        }
        return id
    }

    /** The records in a zone, optionally narrowed to one record name. */
    public async ListRecords(zoneId: string, name?: string): Promise<readonly IDnsRecord[]>
    {
        const base = CloudflareDnsClient.ZonesPath + '/' + encodeURIComponent(zoneId) + CloudflareDnsClient.RecordsSegment
        const query = name === undefined ? '' : `&name=${encodeURIComponent(name)}`
        const raw = await this.Paginate<IRawRecord>(base + '?', query)
        return raw.map(r => CloudflareDnsClient.ToRecord(r))
    }

    /** Creates a record and returns it as stored. */
    public async CreateRecord(zoneId: string, input: IDnsRecordInput): Promise<IDnsRecord>
    {
        const path = CloudflareDnsClient.ZonesPath + '/' + encodeURIComponent(zoneId) + CloudflareDnsClient.RecordsSegment
        const page = await this.api.Send<IRawRecord>(CloudflareHttpMethod.Post, path, CloudflareDnsClient.ToBody(input))
        return CloudflareDnsClient.ToRecord(page.Result)
    }

    /** Replaces a record's fields and returns it as stored. */
    public async UpdateRecord(zoneId: string, recordId: string, input: IDnsRecordInput): Promise<IDnsRecord>
    {
        const path = CloudflareDnsClient.RecordPath(zoneId, recordId)
        const page = await this.api.Send<IRawRecord>(CloudflareHttpMethod.Put, path, CloudflareDnsClient.ToBody(input))
        return CloudflareDnsClient.ToRecord(page.Result)
    }

    /** Deletes a record. */
    public async DeleteRecord(zoneId: string, recordId: string): Promise<void>
    {
        await this.api.Send<{ id: string }>(CloudflareHttpMethod.Delete, CloudflareDnsClient.RecordPath(zoneId, recordId))
    }

    /** Creates the record, or updates the existing one of the same type and name. Returns it as stored. */
    public async UpsertRecord(zoneId: string, input: IDnsRecordInput): Promise<IDnsRecord>
    {
        const existing = (await this.ListRecords(zoneId, input.Name)).find(r => r.Type === input.Type && r.Name === input.Name)
        if (existing === undefined)
        {
            return this.CreateRecord(zoneId, input)
        }
        return this.UpdateRecord(zoneId, existing.Id, input)
    }

    /** Deletes the record of the given type and name when present; returns true when one was removed. */
    public async DeleteRecordByName(zoneId: string, type: DnsRecordType, name: string): Promise<boolean>
    {
        const existing = (await this.ListRecords(zoneId, name)).find(r => r.Type === type && r.Name === name)
        if (existing === undefined)
        {
            return false
        }
        await this.DeleteRecord(zoneId, existing.Id)
        return true
    }

    private async Paginate<T>(basePath: string, extraQuery = ''): Promise<T[]>
    {
        const items: T[] = []
        let page = 1
        let totalPages = 1
        do
        {
            const sep = basePath.endsWith('?') ? '' : (basePath.includes('?') ? '&' : '?')
            const path = `${basePath}${sep}page=${page}&per_page=${CloudflareDnsClient.PageSize}${extraQuery}`
            const result = await this.api.Send<T[]>(CloudflareHttpMethod.Get, path)
            items.push(...result.Result)
            totalPages = result.TotalPages
            page += 1
        }
        while (page <= totalPages)
        return items
    }

    private static RecordPath(zoneId: string, recordId: string): string
    {
        return CloudflareDnsClient.ZonesPath + '/' + encodeURIComponent(zoneId)
            + CloudflareDnsClient.RecordsSegment + '/' + encodeURIComponent(recordId)
    }

    private static ToBody(input: IDnsRecordInput): Record<string, unknown>
    {
        return {
            type: input.Type,
            name: input.Name,
            content: input.Content,
            ttl: input.Ttl ?? CloudflareDnsClient.DefaultTtl,
            proxied: input.Proxied ?? false
        }
    }

    private static ToRecord(raw: IRawRecord): IDnsRecord
    {
        return {
            Id: raw.id,
            Type: raw.type as DnsRecordType,
            Name: raw.name,
            Content: raw.content,
            Ttl: raw.ttl,
            Proxied: raw.proxied ?? false
        }
    }
}
