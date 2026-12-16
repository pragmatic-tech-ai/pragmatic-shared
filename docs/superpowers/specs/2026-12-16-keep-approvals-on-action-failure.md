# Spec: keep a supervised approval when the action fails

Package: `@pragmatic-tech-ai/pragmatic-app-host` (`AutomationGate`, `IApprovalRepository`, `AppHost`).

## Problem

A supervised automation action spends its single-use approval **before** the
action handler runs. `AutomationGate.Redeem` validates the presented approval
and immediately calls `IApprovalRepository.Consume` (`stored = 'approved'` →
`'used'`), then returns a `Run` decision; `AppHost` only afterwards invokes the
route handler. When the handler fails (throws, or writes a 4xx/5xx), the ticket
is already burned, so the operator must re-approve for every retry. Eugene burned
~5 approvals this way while the tenant-create hang was being diagnosed
(platform-admin v0.1.33, shared 0.46.0, engine release 0.1.0-early.53).

## Goal

A supervised approval is spent **only when the action completes successfully**.
On handler failure the approval is released so the same ticket can be retried,
without a new operator decision.

## Constraints to preserve

- **Single use before run.** Two concurrent redeems of one approval must still
  run the action at most once. The claim must happen *before* the handler runs,
  atomically, single-winner — exactly the guarantee `Consume`-before-run gave.
- **Idempotency / no double-run.** A released ticket may be retried; the handler's
  own idempotency is the handler's concern (unchanged).
- **Audit trail.** The in-flight/spent/released transitions must be observable and
  not look like the status moved backwards out of a terminal state.
- **Ticket expiry still bounds everything.** A claim that is never finalized (process
  crash mid-handler) must not stay claimable forever; it expires with the ticket.

## Design: two-phase ticket (reserve → commit / release)

Replace the single `Consume` step with an explicit in-flight phase.

New lifecycle value `ApprovalStatus.InFlight = 'in_flight'`:

```
Pending ─Resolve→ Approved ─Reserve→ InFlight ─Commit→  Used      (handler succeeded)
                                     InFlight ─Release→ Approved  (handler failed; retry OK)
Approved / InFlight  past ticket_expires_at  ⇒ Expired (derived, never stored)
```

`IApprovalRepository` loses `Consume` and gains three atomic, conditional ops
(affected-row count / synchronous check-and-write decide the single winner):

- `Reserve(id, now)` — `approved → in_flight`, only while the ticket is live.
- `Commit(id)` — `in_flight → used`.
- `Release(id)` — `in_flight → approved` (ticket keeps its original expiry, so a
  retry inside the window works; if the window has since passed the released row
  derives to Expired and the operator re-approves).

`AutomationGate.Redeem` calls `Reserve` instead of `Consume`. An `InFlight` status
at redeem time (a claim held by another in-flight attempt) conflicts as `used`, as
does a lost `Reserve` race. The `Run` decision carries `Reserved: <approvalId>` so
the host knows which ticket to settle; Autonomous runs and approval-less runs carry
no `Reserved`.

`AutomationGate.Settle(approvalId, committed)` calls `Commit` or `Release`.

`AppHost` request flow: after the route handler runs for a reserved action, settle
the ticket — **commit** when the handler did not throw and the response status is
`< 400`, **release** otherwise (throw, or 4xx/5xx). The success path is therefore
externally identical to today (ticket ends `Used`, a second redeem conflicts
`used`); only the failure path changes (ticket returns to `Approved`).

## Blast radius

Entirely inside `pragmatic-app-host`. No SQL migration — `'in_flight'` is a new
value in the existing `stored` text column. `Consume` is not referenced outside the
package (platform-admin's group-approval gate uses a separate `IGroupApprovalRepository`).
Consumers `pragmatic-platform-admin` and `pragmatic-tenant-admin` need only a version
bump to pick up the new behaviour.

## Out of scope / follow-ups

- Group approvals (`GroupApprovalGate`, platform-admin) have the same spend-before-run
  shape on `IGroupApprovalRepository.Consume`; a sibling fix can follow if wanted.
- Reclaiming a *stale* `InFlight` claim before its ticket expiry (e.g. a reservation
  deadline shorter than the ticket TTL) is not added; crash-mid-handler is bounded by
  ticket expiry, which is strictly better than today's burn-forever.

## Acceptance

- Repository conformance (in-memory + SQL): Reserve once true then false; Reserve
  false past ticket expiry / pending / unknown; two concurrent Reserve → exactly one
  true; Commit only from in_flight; Release only from in_flight and restores a usable
  Approved ticket; an in_flight row past ticket expiry derives Expired.
- Gate: redeem reserves (status becomes in_flight, Run carries Reserved); second redeem
  of an in-flight ticket conflicts used; lost Reserve conflicts used; two concurrent
  redeems → one Run, one used.
- Host: supervised success commits (second redeem conflicts used — existing test);
  supervised failure (handler throws / writes 5xx) releases, and a retry with the same
  approval then succeeds; Autonomous and human paths unchanged.
