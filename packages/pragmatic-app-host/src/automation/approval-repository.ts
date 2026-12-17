import { Approval, ApprovalStatus } from './approval.js'

/** Storage of queued approvals. Resolve, Reserve, Commit and Release are conditional and atomic. */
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
    /** Claims the ticket before the action runs: true on exactly one call for an Approved approval whose ticket is
     *  live, moving it Approved → InFlight. A concurrent second caller gets false. */
    Reserve(id: string, now: Date): Promise<boolean>
    /** Finalises a claimed ticket after the action succeeds: InFlight → Used. True only if it was InFlight. */
    Commit(id: string): Promise<boolean>
    /** Returns a claimed ticket after the action fails: InFlight → Approved, keeping its original expiry so the same
     *  approval can be retried. True only if it was InFlight. */
    Release(id: string): Promise<boolean>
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

    // Check-and-write run synchronously (no await between read and write) so concurrent callers cannot both win.
    public Reserve(id: string, now: Date): Promise<boolean>
    {
        const row = this.rows.get(id)
        if (row === undefined || row.Stored !== ApprovalStatus.Approved || row.TicketExpiresAt === undefined || row.TicketExpiresAt.getTime() <= now.getTime())
        {
            return Promise.resolve(false)
        }
        this.Store(row, ApprovalStatus.InFlight)
        return Promise.resolve(true)
    }

    public Commit(id: string): Promise<boolean>
    {
        return Promise.resolve(this.Settle(id, ApprovalStatus.Used))
    }

    public Release(id: string): Promise<boolean>
    {
        return Promise.resolve(this.Settle(id, ApprovalStatus.Approved))
    }

    /** InFlight → next; true only when the row is currently InFlight. */
    private Settle(id: string, next: ApprovalStatus.Used | ApprovalStatus.Approved): boolean
    {
        const row = this.rows.get(id)
        if (row === undefined || row.Stored !== ApprovalStatus.InFlight)
        {
            return false
        }
        this.Store(row, next)
        return true
    }

    private Store(row: Approval, stored: ApprovalStatus): void
    {
        this.rows.set(row.Id, new Approval(row.Id, row.Principal, row.ActionId, row.Method, row.Path, row.Digest, row.Preview, row.SubmittedAt, row.ExpiresAt, stored, row.ResolvedBy, row.ResolvedAt, row.Reason, row.TicketExpiresAt))
    }

    private Newest(): Approval[]
    {
        return [...this.rows.values()].sort((a, b) => b.SubmittedAt.getTime() - a.SubmittedAt.getTime())
    }
}
