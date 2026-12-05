import type { ISqlSession } from '@pragmatic-tech-ai/todl'
import { SqlMigration, SqlMigrationModule, SqlMigrationRunner } from '@pragmatic-tech-ai/pragmatic-realm-adapters'
import { AutomationPolicy } from './automation-policy.js'
import type { IAutomationPolicyRepository } from './automation-policy-repository.js'

/** Schema of the persisted automation policy: one document row. */
export class SqlAutomationPolicyMigrations extends SqlMigrationModule
{
    private static readonly V1 = new SqlMigration(1, [
        'CREATE TABLE app_host_automation_policy (id integer PRIMARY KEY, document text NOT NULL, updated_at timestamptz NOT NULL)',
    ])

    public readonly Name = 'app_host.automation_policy'

    public Migrations(): readonly SqlMigration[]
    {
        return [SqlAutomationPolicyMigrations.V1]
    }
}

/** Postgres IAutomationPolicyRepository: the policy is one JSON document in the single row `id = 1`, upserted. */
export class SqlAutomationPolicyRepository implements IAutomationPolicyRepository
{
    private static readonly RowId = 1
    private static readonly LoadSql = 'SELECT document FROM app_host_automation_policy WHERE id = $1'
    private static readonly UpsertSql = 'INSERT INTO app_host_automation_policy (id, document, updated_at) VALUES ($1, $2, $3) ON CONFLICT (id) DO UPDATE SET document = EXCLUDED.document, updated_at = EXCLUDED.updated_at'

    private constructor(private readonly session: ISqlSession)
    {
    }

    public static async Open(session: ISqlSession): Promise<SqlAutomationPolicyRepository>
    {
        await SqlMigrationRunner.Run(session, new SqlAutomationPolicyMigrations())
        return new SqlAutomationPolicyRepository(session)
    }

    public async Load(): Promise<AutomationPolicy>
    {
        const row = (await this.session.Query(SqlAutomationPolicyRepository.LoadSql, [SqlAutomationPolicyRepository.RowId]))[0]
        return row === undefined ? AutomationPolicy.Default() : AutomationPolicy.FromJson(JSON.parse(String(row.document)))
    }

    public async Save(policy: AutomationPolicy): Promise<void>
    {
        await this.session.Execute(SqlAutomationPolicyRepository.UpsertSql, [SqlAutomationPolicyRepository.RowId, JSON.stringify(policy.ToJson()), policy.UpdatedAt ?? new Date()])
    }
}
