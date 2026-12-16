import type { ISqlSession, SqlRow } from '@pragmatic-tech-ai/todl'
import { SqlMigration, SqlMigrationModule, SqlMigrationRunner } from '@pragmatic-tech-ai/pragmatic-realm-adapters'
import { Approval, ApprovalStatus } from './approval.js'
import type { IApprovalRepository } from './approval-repository.js'

/** Schema of the approvals queue. */
export class SqlApprovalMigrations extends SqlMigrationModule
{
    private static readonly V1 = new SqlMigration(1, [
        'CREATE TABLE app_host_approvals (id text PRIMARY KEY, principal text NOT NULL, action_id text NOT NULL, method text NOT NULL, path text NOT NULL, digest text NOT NULL, preview text NOT NULL, submitted_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, stored text NOT NULL, resolved_by text, resolved_at timestamptz, reason text, ticket_expires_at timestamptz)',
        'CREATE INDEX app_host_approvals_principal_digest ON app_host_approvals (principal, digest)',
        'CREATE INDEX app_host_approvals_submitted ON app_host_approvals (submitted_at)',
    ])

    public readonly Name = 'app_host.approvals'

    public Migrations(): readonly SqlMigration[]
    {
        return [SqlApprovalMigrations.V1]
    }
}

/**
 * Postgres IApprovalRepository. Resolve, Reserve, Commit and Release are single conditional UPDATEs whose
 * affected-row count decides the winner, so concurrent callers cannot both succeed. List filters the derived status
 * app-side, which is correct for this table because Create prunes it to a bounded 90-day window.
 */
export class SqlApprovalRepository implements IApprovalRepository
{
    private static readonly Columns = 'id, principal, action_id, method, path, digest, preview, submitted_at, expires_at, stored, resolved_by, resolved_at, reason, ticket_expires_at'
    private static readonly InsertSql = 'INSERT INTO app_host_approvals (id, principal, action_id, method, path, digest, preview, submitted_at, expires_at, stored, resolved_by, resolved_at, reason, ticket_expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)'
    private static readonly PruneSql = 'DELETE FROM app_host_approvals WHERE submitted_at < $1'
    private static readonly FindPendingSql = 'SELECT ' + SqlApprovalRepository.Columns + " FROM app_host_approvals WHERE principal = $1 AND digest = $2 AND stored = 'pending' AND expires_at > $3 ORDER BY submitted_at DESC"
    private static readonly GetSql = 'SELECT ' + SqlApprovalRepository.Columns + ' FROM app_host_approvals WHERE id = $1'
    private static readonly ListSql = 'SELECT ' + SqlApprovalRepository.Columns + ' FROM app_host_approvals ORDER BY submitted_at DESC'
    private static readonly ListByPrincipalSql = 'SELECT ' + SqlApprovalRepository.Columns + ' FROM app_host_approvals WHERE principal = $1 ORDER BY submitted_at DESC'
    private static readonly ResolveSql = "UPDATE app_host_approvals SET stored = $2, resolved_by = $3, resolved_at = $4, reason = $5, ticket_expires_at = $6 WHERE id = $1 AND stored = 'pending' AND expires_at > $7"
    private static readonly ReserveSql = "UPDATE app_host_approvals SET stored = 'in_flight' WHERE id = $1 AND stored = 'approved' AND ticket_expires_at > $2"
    private static readonly CommitSql = "UPDATE app_host_approvals SET stored = 'used' WHERE id = $1 AND stored = 'in_flight'"
    private static readonly ReleaseSql = "UPDATE app_host_approvals SET stored = 'approved' WHERE id = $1 AND stored = 'in_flight'"

    private constructor(private readonly session: ISqlSession)
    {
    }

    public static async Open(session: ISqlSession): Promise<SqlApprovalRepository>
    {
        await SqlMigrationRunner.Run(session, new SqlApprovalMigrations())
        return new SqlApprovalRepository(session)
    }

    public async Create(approval: Approval, now: Date): Promise<void>
    {
        await this.session.Execute(SqlApprovalRepository.InsertSql, [
            approval.Id, approval.Principal, approval.ActionId, approval.Method, approval.Path, approval.Digest, approval.Preview,
            approval.SubmittedAt, approval.ExpiresAt, approval.Stored,
            approval.ResolvedBy ?? null, approval.ResolvedAt ?? null, approval.Reason ?? null, approval.TicketExpiresAt ?? null,
        ])
        const cutoff = Approval.PruneCutoff(now)
        await this.session.Execute(SqlApprovalRepository.PruneSql, [cutoff])
    }

    public async FindPending(principal: string, digest: string, now: Date): Promise<Approval | undefined>
    {
        const rows = await this.session.Query(SqlApprovalRepository.FindPendingSql, [principal, digest, now])
        return rows.length === 0 ? undefined : SqlApprovalRepository.ToApproval(rows[0])
    }

    public async Get(id: string): Promise<Approval | undefined>
    {
        const rows = await this.session.Query(SqlApprovalRepository.GetSql, [id])
        return rows.length === 0 ? undefined : SqlApprovalRepository.ToApproval(rows[0])
    }

    public async List(status: ApprovalStatus | undefined, now: Date, limit: number, principal?: string): Promise<readonly Approval[]>
    {
        const rows = principal === undefined
            ? await this.session.Query(SqlApprovalRepository.ListSql, [])
            : await this.session.Query(SqlApprovalRepository.ListByPrincipalSql, [principal])
        const all = rows.map(row => SqlApprovalRepository.ToApproval(row))
        return all.filter(a => status === undefined || a.StatusAt(now) === status).slice(0, limit)
    }

    public async Resolve(id: string, outcome: ApprovalStatus.Approved | ApprovalStatus.Refused, actor: string, reason: string | undefined, ticketExpiresAt: Date | undefined, now: Date): Promise<boolean>
    {
        const count = await this.session.Execute(SqlApprovalRepository.ResolveSql, [id, outcome, actor, now, reason ?? null, ticketExpiresAt ?? null, now])
        return count === 1
    }

    public async Reserve(id: string, now: Date): Promise<boolean>
    {
        const count = await this.session.Execute(SqlApprovalRepository.ReserveSql, [id, now])
        return count === 1
    }

    public async Commit(id: string): Promise<boolean>
    {
        const count = await this.session.Execute(SqlApprovalRepository.CommitSql, [id])
        return count === 1
    }

    public async Release(id: string): Promise<boolean>
    {
        const count = await this.session.Execute(SqlApprovalRepository.ReleaseSql, [id])
        return count === 1
    }

    private static ToApproval(row: SqlRow): Approval
    {
        return new Approval(
            String(row.id), String(row.principal), String(row.action_id), String(row.method), String(row.path), String(row.digest), String(row.preview),
            SqlApprovalRepository.ToDate(row.submitted_at), SqlApprovalRepository.ToDate(row.expires_at), row.stored as ApprovalStatus,
            SqlApprovalRepository.Optional(row.resolved_by), SqlApprovalRepository.OptionalDate(row.resolved_at),
            SqlApprovalRepository.Optional(row.reason), SqlApprovalRepository.OptionalDate(row.ticket_expires_at),
        )
    }

    private static ToDate(value: unknown): Date
    {
        return new Date(value as string | Date)
    }

    private static Optional(value: unknown): string | undefined
    {
        return value === null || value === undefined ? undefined : String(value)
    }

    private static OptionalDate(value: unknown): Date | undefined
    {
        return value === null || value === undefined ? undefined : SqlApprovalRepository.ToDate(value)
    }
}
