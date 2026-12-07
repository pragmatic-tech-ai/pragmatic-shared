/**
 * What a notifier is told about a newly queued approval. It deliberately holds no preview, method, path or body: a
 * notification channel (mail, chat) never carries the request (no body in any channel). The link carries no authority.
 * Immutable: the dates are the notice's own copies and the object is frozen.
 */
export class ApprovalNotice
{
    public readonly SubmittedAt: Date
    public readonly ExpiresAt: Date

    public constructor(
        public readonly ApprovalId: string,
        public readonly ActionId: string,
        /** The service principal's client id (the approval's Principal). */
        public readonly Principal: string,
        submittedAt: Date,
        expiresAt: Date,
        /** The per-approval console link (AutomationLinks), when the gate has links. */
        public readonly Link: string | undefined,
        /** The catalogue console kind the approval was queued on (CatalogueConsole). */
        public readonly Console: string,
    )
    {
        this.SubmittedAt = new Date(submittedAt.getTime())
        this.ExpiresAt = new Date(expiresAt.getTime())
        Object.freeze(this)
    }
}

/**
 * Told when a new approval is queued (never for an identical re-send that finds the pending one). Best effort: the
 * host calls it after the 202 is written, never awaits it on the response path, and logs a failure (ApprovalNotifyError,
 * name and message only) without affecting the request. A notifier implementation lives above app-host (e.g.
 * pragmatic-mail's ApprovalMailNotifier); app-host only defines the seam.
 */
export interface IApprovalNotifier
{
    /** Must end its own work within the gate's NotifyLimit.DeadlineMs: the host frees the slot then, but cannot cancel it. */
    Queued(notice: ApprovalNotice): Promise<void>
}

/** A failed approval notification, as the host logs it: the approval id and the failure's name and message only. The
 *  original error is not attached (no cause, no stack of it), so nothing it carries (a server reply, the notice) leaks. */
export class ApprovalNotifyError extends Error
{
    private static readonly ErrorName = 'ApprovalNotifyError'
    private static readonly Prefix = 'approval notifier failed for approval '
    private static readonly Separator = ': '
    private static readonly NonErrorFailure = 'non-error failure'

    private constructor(message: string)
    {
        super(message)
        this.name = ApprovalNotifyError.ErrorName
    }

    public static Of(approvalId: string, failure: unknown): ApprovalNotifyError
    {
        const K = ApprovalNotifyError
        return new ApprovalNotifyError(K.Prefix + approvalId + K.Separator + K.Detail(failure))
    }

    /** An Error's name and message, a string as it is; anything else (whose rendering could throw or carry anything)
     *  a fixed text. */
    private static Detail(failure: unknown): string
    {
        const K = ApprovalNotifyError
        try
        {
            if (failure instanceof Error)
            {
                return String(failure.name) + K.Separator + String(failure.message)
            }
            return typeof failure === 'string' ? failure : K.NonErrorFailure
        }
        catch
        {
            return K.NonErrorFailure
        }
    }
}
