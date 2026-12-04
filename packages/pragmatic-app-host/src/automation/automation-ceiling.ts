/** The highest automation a catalogued action can ever receive — the reviewed, code-level security artifact.
 *  Ordered `None` < `Supervised` < `Autonomous`; `None` is the non-delegable floor (the wall). A runtime setting may
 *  lower an action below its ceiling or turn it off, never above it. See the permission-model design §5.1/§5.2. */
export enum AutomationCeiling
{
    /** The wall: never delegable to automation, whatever the runtime setting says. */
    None = 'none',
    /** Delegable, but a `Supervised` action needs a human step (the chat go-ahead, or the async approval queue). */
    Supervised = 'supervised',
    /** Delegable unattended: the agent does it and audits it. */
    Autonomous = 'autonomous',
}
