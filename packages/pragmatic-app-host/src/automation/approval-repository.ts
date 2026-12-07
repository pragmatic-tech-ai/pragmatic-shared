import { Approval, ApprovalStatus } from './approval.js'

/** Storage of queued approvals. Resolve and Consume are conditional and atomic. */
export interface IApprovalRepository
{
    /** Stores the approval and prunes rows submitted more than 90 days before now. */
    Create(approval: Approval, now: Date): Promise<void>
    /** The newest approval that is Pending and unexpired for this principal and digest. */
    FindPending(principal: string, digest: string, now: Date): Promise<Approval | undefined>
    Get(id: string): Promise<Approval | undefined>
    /** Newest first; the status filter applies to the derived status at now. With `principal`, only the approvals that
     *  principal submitted (a service principal's own list). */
    List(status: ApprovalStatus | undefined, now: Date, limit: number, principal?: string): Promise<readonly Approval[]>
    /** True only if the approval was Pending and unexpired. */
    Resolve(id: string, outcome: ApprovalStatus.Approved | ApprovalStatus.Refused, actor: string, reason: string | undefined, ticketExpiresAt: Date | undefined, now: Date): Promise<boolean>
    /** Single use: true on exactly one call for an Approved approval whose ticket is live. */
    Consume(id: string, now: Date): Promise<boolean>
}

export class InMemoryApprovalRepository implements IApprovalRepository
{
    private static readonly DuplicateIdMessage = 'Duplicate approval id: '

    private readonly rows = new Map<string, Approval>()

    public Create(approval: Approval, now: Date): Promise<void>
    {
        if (this.rows.has(approval.Id))
        {
            return Promise.reject(new Error(InMemoryApprovalRepository.DuplicateIdMessage + approval.Id))
        }
        this.rows.set(approval.Id, approval)
        const cutoff = Approval.PruneCutoff(now).getTime()
        for (const [id, row] of this.rows)
        {
            if (row.SubmittedAt.getTime() < cutoff)
            {
                this.rows.delete(id)
            }
        }
        return Promise.resolve()
    }

    public FindPending(principal: string, digest: string, now: Date): Promise<Approval | undefined>
    {
        const match = this.Newest().find(a => a.Principal === principal && a.Digest === digest && a.StatusAt(now) === ApprovalStatus.Pending)
        return Promise.resolve(match)
    }

    public Get(id: string): Promise<Approval | undefined>
    {
        return Promise.resolve(this.rows.get(id))
    }

    public List(status: ApprovalStatus | undefined, now: Date, limit: number, principal?: string): Promise<readonly Approval[]>
    {
        const all = this.Newest().filter(a => (principal === undefined || a.Principal === principal) && (status === undefined || a.StatusAt(now) === status))
        return Promise.resolve(all.slice(0, limit))
    }

    // Check-and-write run synchronously (no await between read and write) so concurrent callers cannot both win.
    public Resolve(id: string, outcome: ApprovalStatus.Approved | ApprovalStatus.Refused, actor: string, reason: string | undefined, ticketExpiresAt: Date | undefined, now: Date): Promise<boolean>
    {
        const row = this.rows.get(id)
        if (row === undefined || row.StatusAt(now) !== ApprovalStatus.Pending)
        {
            return Promise.resolve(false)
        }
        this.rows.set(id, new Approval(row.Id, row.Principal, row.ActionId, row.Method, row.Path, row.Digest, row.Preview, row.SubmittedAt, row.ExpiresAt, outcome, actor, now, reason, ticketExpiresAt))
        return Promise.resolve(true)
    }

    public Consume(id: string, now: Date): Promise<boolean>
    {
        const row = this.rows.get(id)
        if (row === undefined || row.Stored !== ApprovalStatus.Approved || row.TicketExpiresAt === undefined || row.TicketExpiresAt.getTime() <= now.getTime())
        {
            return Promise.resolve(false)
        }
        this.rows.set(id, new Approval(row.Id, row.Principal, row.ActionId, row.Method, row.Path, row.Digest, row.Preview, row.SubmittedAt, row.ExpiresAt, ApprovalStatus.Used, row.ResolvedBy, row.ResolvedAt, row.Reason, row.TicketExpiresAt))
        return Promise.resolve(true)
    }

    private Newest(): Approval[]
    {
        return [...this.rows.values()].sort((a, b) => b.SubmittedAt.getTime() - a.SubmittedAt.getTime())
    }
}
