import { createHash, randomBytes } from 'node:crypto'

/** Lifecycle of a queued approval. Expired is derived from the clock, never stored. */
export enum ApprovalStatus
{
    Pending = 'pending',
    Approved = 'approved',
    Refused = 'refused',
    /** The ticket is claimed by an in-progress action; it commits to Used on success or releases to Approved on failure. */
    InFlight = 'in_flight',
    Used = 'used',
    Expired = 'expired',
}

/** A queued request awaiting (or holding) an operator decision. Immutable; the digest never leaves the server. */
export class Approval
{
    private static readonly KeyId = 'id'
    private static readonly KeyStatus = 'status'
    private static readonly KeyAction = 'action'
    private static readonly KeyMethod = 'method'
    private static readonly KeyPath = 'path'
    private static readonly KeyPreview = 'preview'
    private static readonly KeySubmittedAt = 'submittedAt'
    private static readonly KeyExpiresAt = 'expiresAt'
    private static readonly KeyResolvedBy = 'resolvedBy'
    private static readonly KeyResolvedAt = 'resolvedAt'
    private static readonly KeyReason = 'reason'
    private static readonly KeyTicketExpiresAt = 'ticketExpiresAt'
    private static readonly KeyLink = 'link'

    private static readonly PruneDays = 90
    private static readonly DayMs = 86_400_000

    public constructor(
        public readonly Id: string,
        public readonly Principal: string,
        public readonly ActionId: string,
        public readonly Method: string,
        public readonly Path: string,
        public readonly Digest: string,
        public readonly Preview: string,
        public readonly SubmittedAt: Date,
        public readonly ExpiresAt: Date,
        public readonly Stored: ApprovalStatus,
        public readonly ResolvedBy: string | undefined,
        public readonly ResolvedAt: Date | undefined,
        public readonly Reason: string | undefined,
        public readonly TicketExpiresAt: Date | undefined,
    )
    {
    }

    /** Rows submitted before this instant are pruned; the single home of the retention window. */
    public static PruneCutoff(now: Date): Date
    {
        return new Date(now.getTime() - Approval.PruneDays * Approval.DayMs)
    }

    /** Expired AT the boundary instant, matching the SQL conditionals (expires_at > now) so backends agree and fail closed. */
    public StatusAt(now: Date): ApprovalStatus
    {
        if (this.Stored === ApprovalStatus.Pending && now.getTime() >= this.ExpiresAt.getTime())
        {
            return ApprovalStatus.Expired
        }
        if ((this.Stored === ApprovalStatus.Approved || this.Stored === ApprovalStatus.InFlight) && this.TicketExpiresAt !== undefined && now.getTime() >= this.TicketExpiresAt.getTime())
        {
            return ApprovalStatus.Expired
        }
        return this.Stored
    }

    /** The operator-facing projection. Deliberately omits the digest. `link` (the console link that opens this
     *  approval, AutomationLinks) is added when given. */
    public ToView(now: Date, link?: string): Record<string, unknown>
    {
        const view: Record<string, unknown> = {
            [Approval.KeyId]: this.Id,
            [Approval.KeyStatus]: this.StatusAt(now),
            [Approval.KeyAction]: this.ActionId,
            [Approval.KeyMethod]: this.Method,
            [Approval.KeyPath]: this.Path,
            [Approval.KeyPreview]: this.Preview,
            [Approval.KeySubmittedAt]: this.SubmittedAt.toISOString(),
            [Approval.KeyExpiresAt]: this.ExpiresAt.toISOString(),
        }
        if (this.ResolvedBy !== undefined)
        {
            view[Approval.KeyResolvedBy] = this.ResolvedBy
        }
        if (this.ResolvedAt !== undefined)
        {
            view[Approval.KeyResolvedAt] = this.ResolvedAt.toISOString()
        }
        if (this.Reason !== undefined)
        {
            view[Approval.KeyReason] = this.Reason
        }
        if (this.TicketExpiresAt !== undefined)
        {
            view[Approval.KeyTicketExpiresAt] = this.TicketExpiresAt.toISOString()
        }
        if (link !== undefined)
        {
            view[Approval.KeyLink] = link
        }
        return view
    }
}

/** Binds an approval to the exact request: method, path, canonical query and body bytes. */
export class RequestDigest
{
    private static readonly Sha256 = 'sha256'
    private static readonly Hex = 'hex'
    private static readonly Utf8 = 'utf8'
    private static readonly Newline = '\n'

    public static Of(method: string, path: string, query: URLSearchParams, body: Buffer): string
    {
        const sorted = new URLSearchParams()
        for (const [key, value] of [...query.entries()].sort((a, b) => RequestDigest.Compare(a, b)))
        {
            sorted.append(key, value)
        }
        const prefix = method.toUpperCase() + RequestDigest.Newline + path + RequestDigest.Newline + sorted.toString() + RequestDigest.Newline
        return createHash(RequestDigest.Sha256).update(prefix, RequestDigest.Utf8).update(body).digest(RequestDigest.Hex)
    }

    private static Compare(a: [string, string], b: [string, string]): number
    {
        if (a[0] !== b[0])
        {
            return a[0] < b[0] ? -1 : 1
        }
        if (a[1] !== b[1])
        {
            return a[1] < b[1] ? -1 : 1
        }
        return 0
    }
}

/** A bounded, secret-free rendering of the request body for the operator. */
export class ApprovalPreview
{
    private static readonly SensitivePlaceholder = '[sensitive]'
    private static readonly OpenBytes = '<'
    private static readonly CloseBytes = ' bytes>'
    private static readonly Utf8 = 'utf8'
    private static readonly MaxPreviewChars = 4096

    public static Of(body: Buffer, sensitive: readonly string[]): string
    {
        const parsed = ApprovalPreview.TryParse(body)
        let result: string
        if (parsed === undefined)
        {
            result = ApprovalPreview.OpenBytes + body.length + ApprovalPreview.CloseBytes
        }
        else
        {
            const copy: Record<string, unknown> = { ...parsed }
            for (const key of sensitive)
            {
                if (Object.prototype.hasOwnProperty.call(copy, key))
                {
                    copy[key] = ApprovalPreview.SensitivePlaceholder
                }
            }
            result = JSON.stringify(copy)
        }
        return result.slice(0, ApprovalPreview.MaxPreviewChars)
    }

    private static TryParse(body: Buffer): Record<string, unknown> | undefined
    {
        try
        {
            const value: unknown = JSON.parse(body.toString(ApprovalPreview.Utf8))
            if (typeof value === 'object' && value !== null && !Array.isArray(value))
            {
                return value as Record<string, unknown>
            }
        }
        catch
        {
            return undefined
        }
        return undefined
    }
}

export class ApprovalIds
{
    private static readonly IdBytes = 16
    private static readonly Base64Url = 'base64url'

    public static New(): string
    {
        return randomBytes(ApprovalIds.IdBytes).toString(ApprovalIds.Base64Url)
    }
}
