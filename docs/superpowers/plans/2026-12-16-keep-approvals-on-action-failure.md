# Plan: keep a supervised approval when the action fails

Spec: ../specs/2026-12-16-keep-approvals-on-action-failure.md
Branch from `origin/main` (pragmatic-shared). Tests/builds on hive-laptop via dev-kit hive-run.

## Steps

1. **`approval.ts`** — add `ApprovalStatus.InFlight = 'in_flight'`. Extend
   `StatusAt` so a stored `InFlight` past `TicketExpiresAt` derives `Expired`
   (same rule as `Approved`); a live `InFlight` returns `InFlight`.

2. **`approval-repository.ts`** — `IApprovalRepository`: drop `Consume`, add
   `Reserve(id, now)`, `Commit(id)`, `Release(id)`. Update the interface doc.
   `InMemoryApprovalRepository`: implement all three as synchronous check-and-write
   (no await between read and write) so concurrent callers can't both win.

3. **`sql-approval-repository.ts`** — replace `ConsumeSql`/`Consume` with
   `ReserveSql` (`SET stored='in_flight' WHERE id=$1 AND stored='approved' AND
   ticket_expires_at > $2`), `CommitSql` (`SET stored='used' WHERE id=$1 AND
   stored='in_flight'`), `ReleaseSql` (`SET stored='approved' WHERE id=$1 AND
   stored='in_flight'`). No migration (new value in existing text column).

4. **`automation-gate.ts`** — `RunDecision` gains `Reserved?: string`. `Redeem`
   calls `Reserve` instead of `Consume`; an `InFlight` (or `Used`) status conflicts
   `used`; a lost `Reserve` conflicts `used`; `Run` carries `Reserved: approval.Id`.
   Add `Settle(approvalId, committed)` → `Commit` / `Release`. Autonomous/approval-less
   `Run` leaves `Reserved` undefined.

5. **`app-host.ts`** — capture `decision.Reserved`. After the handler: on normal
   completion settle committed = `res.statusCode < StatusBadRequest`; in the catch,
   settle committed = false. Guard with a `settled` flag so it runs once.

6. **Tests** (hive-laptop): update `approval-repositories.test.ts` (Reserve/Commit/
   Release conformance incl. concurrency + in_flight expiry), `automation-gate.test.ts`
   (ReserveDeniedRepository; Run carries Reserved; in-flight second redeem → used),
   `app-host-automation-gate.test.ts` (add failure-releases-and-retry-succeeds; keep
   success-commits). Run the app-host package suite, then `cargo`/node CI as the repo
   defines.

7. **Consumers** — bump `pragmatic-platform-admin` and `pragmatic-tenant-admin` to the
   new shared version (behaviour-only; no code change expected). Publish shared packages
   properly (standing approval).

8. **Release/deploy** — a console roll or engine release is **gated on Eugene's go**;
   ask before deploying. PR for the shared change first.
