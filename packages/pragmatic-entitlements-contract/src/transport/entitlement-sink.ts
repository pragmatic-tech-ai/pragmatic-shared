import type { EntitlementStatement } from '../statement/entitlement-statement.js'

/**
 * Where the platform admin console keeps the statements it accepts (its operational records are derived from them).
 * The receiver serialises calls per subject within one process; a sink shared by several processes must make Apply
 * conditional on the version itself. A `subject` is a statement's {@link EntitlementStatement.Subject} — a client or
 * a tenant, each with its own version sequence.
 */
export interface IEntitlementSink
{
    /** The version of the subject's statement held now, or undefined when none. */
    CurrentVersion(subject: string): Promise<number | undefined>
    /** Keeps a statement newer than the current one (key it by the statement's {@link EntitlementStatement.Subject}). */
    Apply(statement: EntitlementStatement): Promise<void>
}
