import { CloudflareApiError, CloudflareHttpMethod } from './cloudflare-api.js'
import type { ICloudflareApi, ICloudflareResult } from './cloudflare-api.js'

/** The shape of a Cloudflare v4 response envelope, as the API sends it (snake_case on the wire). */
interface IRawEnvelope<T>
{
    success: boolean
    errors?: ReadonlyArray<{ code?: number, message?: string }>
    result: T
    result_info?: { total_pages?: number }
}

/** `fetch`-based ICloudflareApi over the Cloudflare v4 REST API. The bearer token is sent on every request;
 *  the base URL defaults to the public API and is overridable for tests against a mock. Owns no state. */
export class RealCloudflareApi implements ICloudflareApi
{
    private static readonly DefaultBaseUrl = 'https://api.cloudflare.com/client/v4'
    private static readonly ContentType = 'application/json'
    private static readonly AuthScheme = 'Bearer '
    private static readonly TransportMessage = 'Cloudflare API request failed'

    private readonly token: string
    private readonly baseUrl: string

    public constructor(token: string, baseUrl: string = RealCloudflareApi.DefaultBaseUrl)
    {
        this.token = token
        this.baseUrl = baseUrl.replace(/\/+$/, '')
    }

    public async Send<T>(method: CloudflareHttpMethod, path: string, body?: unknown): Promise<ICloudflareResult<T>>
    {
        const headers: Record<string, string> = {
            Authorization: RealCloudflareApi.AuthScheme + this.token
        }
        if (body !== undefined)
        {
            headers['Content-Type'] = RealCloudflareApi.ContentType
        }
        const response = await fetch(this.baseUrl + path, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body)
        })
        const envelope = await RealCloudflareApi.ReadEnvelope<T>(response)
        if (!response.ok || !envelope.success)
        {
            throw RealCloudflareApi.ErrorFor(response.status, envelope)
        }
        return {
            Result: envelope.result,
            TotalPages: envelope.result_info?.total_pages ?? 1
        }
    }

    private static async ReadEnvelope<T>(response: Response): Promise<IRawEnvelope<T>>
    {
        try
        {
            return await response.json() as IRawEnvelope<T>
        }
        catch
        {
            throw new CloudflareApiError(RealCloudflareApi.TransportMessage, response.status)
        }
    }

    private static ErrorFor<T>(status: number, envelope: IRawEnvelope<T>): CloudflareApiError
    {
        const first = envelope.errors?.[0]
        const message = first?.message ?? RealCloudflareApi.TransportMessage
        return new CloudflareApiError(message, status, first?.code)
    }
}
