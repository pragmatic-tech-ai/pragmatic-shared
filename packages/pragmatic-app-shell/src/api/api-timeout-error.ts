/**
 * A request sent by the API client did not get a response within the client's timeout and was aborted. Unlike
 * {@link ApiError} this carries no HTTP status — no answer ever arrived — so callers distinguish "the server refused"
 * from "the server never replied". The message names only the HTTP method and the own-origin route (never the body or
 * any secret), so it is safe to surface and log instead of the bare `fetch failed` an unbounded request would throw.
 */
export class ApiTimeoutError extends Error
{
    private static readonly ErrorName = 'ApiTimeoutError'
    private static readonly MessagePrefix = 'Request timed out after '
    private static readonly MessageInfix = ' ms: '
    private static readonly MessageSeparator = ' '

    /** The HTTP method of the request that timed out. */
    public readonly Method: string
    /** The own-origin route of the request that timed out (a path, never a body or secret). */
    public readonly Route: string
    /** The timeout that elapsed before the request was aborted, in milliseconds. */
    public readonly TimeoutMs: number

    public constructor(method: string, route: string, timeoutMs: number)
    {
        super(ApiTimeoutError.MessagePrefix + timeoutMs + ApiTimeoutError.MessageInfix + method + ApiTimeoutError.MessageSeparator + route)
        this.name = ApiTimeoutError.ErrorName
        this.Method = method
        this.Route = route
        this.TimeoutMs = timeoutMs
    }

    /** Whether an unknown error is a request timeout (a convenience for call sites that branch on it). */
    public static Is(error: unknown): boolean
    {
        return error instanceof ApiTimeoutError
    }
}
