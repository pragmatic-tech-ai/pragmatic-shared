/** HTTP verbs used against the Cloudflare REST API. A fixed set, so an enum rather than string literals. */
export enum CloudflareHttpMethod
{
    Get = 'GET',
    Post = 'POST',
    Put = 'PUT',
    Delete = 'DELETE'
}

/** One page of a Cloudflare API response: the decoded `result` payload plus the page count the API reported
 *  (1 when the endpoint is not paginated), so a caller can walk every page. */
export interface ICloudflareResult<T>
{
    readonly Result: T
    readonly TotalPages: number
}

/** The narrow Cloudflare transport seam the DNS client needs. Injected so the client is unit-testable
 *  against a fake and integration-tested against the live API. Each call targets a path under the API base
 *  (e.g. `/zones`), carries the bearer token, and resolves the `result` of a successful envelope or throws
 *  CloudflareApiError on `success: false` or a transport failure. */
export interface ICloudflareApi
{
    Send<T>(method: CloudflareHttpMethod, path: string, body?: unknown): Promise<ICloudflareResult<T>>
}

/** Raised when the Cloudflare API returns `success: false` or a non-2xx status. Carries the first error code
 *  and message the API reported, when present. */
export class CloudflareApiError extends Error
{
    public readonly Code: number | undefined
    public readonly Status: number | undefined

    public constructor(message: string, status?: number, code?: number)
    {
        super(message)
        this.name = 'CloudflareApiError'
        this.Status = status
        this.Code = code
    }
}
