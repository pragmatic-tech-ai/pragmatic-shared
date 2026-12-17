# @pragmatic-tech-ai/pragmatic-entitlements-contract

The entitlement statement: what the clients ledger states about one client, sent to the platform admin console over
the mesh. Design: `dev-kit/docs/superpowers/specs/2026-11-20-d2-contracts-design.md`.

- `EntitlementStatement` (schema 2, strict codec) is an abstract base with two concrete types, told apart by a
  `Scope` discriminator (`EntitlementScope`) and each with its own codec:
  - **`ClientEntitlementStatement`** — the client as a whole: its `EntitlementState` (active or suspended via a
    client-level hold) and its client-wide `tenants` cap. Gates `create-tenant`. No tenant, no plan.
  - **`TenantEntitlementStatement`** — one tenant: its plan id, state and `hives`/`verified-domains` budget. Gates
    `enrol-hive` / `verify-email-domain`. Also names the owning client id and the client's admins.
  Both carry `ClientKind` (organisation or person, one model), client name, customer admins (`CentralLoginSubject`:
  issuer, subject, email), `EntitlementLimits` (named integer limits; no price: a free plan is a plan with its own
  limits), and a `Version` that only grows per `Subject` (`client:<id>` or `tenant:<id>` — the receiver keeps the
  newest per subject, so a client and a tenant never share a sequence). `EntitlementStatements.Parse` decodes either
  by reading the `Scope`. Rollout drains the statement outbox before cutover, so there is no schema-1 back-compat
  decode.
- `Entitlement.Decide(operation, currentUsage)` / `Allows(...)` for the gated `EntitledOperation`s (`create-tenant`
  → `tenants`, `enrol-hive` → `hives`, `verify-email-domain` → `verified-domains`): `allowed`, `suspended`,
  `not-in-plan` (no such limit), `limit-reached`. `EntitledOperations.ScopeOf(operation)` / `ScopeOfLimit(limit)`
  name the scope each is decided against: `tenants` is client-wide, `hives`/`verified-domains` are per tenant.
- `EntitlementSender` (ledger) → `POST /internal/entitlements/v1/statements` → `EntitlementReceiver` (platform admin
  console; a `RouteDefinition` for `pragmatic-app-host`, or transport-free `Receive`): HMAC bearer of the link
  (`EntitlementsLink.CredentialFromFile`), strict decoding, per-client serialisation, newer versions handed to the
  application's `IEntitlementSink`, equal ones `duplicate`, older ones `stale`.
- Shared by the two API contracts: `CentralLoginSubject`, `ICentralLoginVerifier` (the application verifies the
  central login's ID tokens), `CentralLoginSubjectVerifier` (the `ICentralLoginVerifier` over a realm token verifier:
  `CentralLoginTokenVerifier` of `pragmatic-identity-source-pragmatic`, or a `RealmTokenVerifier` for a configured
  issuer), `CustomerCallAuthenticator` (link bearer plus the customer's own token in `x-pragmatic-customer-token`).

Dependencies: the workspace's `pragmatic-app-host` and `pragmatic-identity-source-oidc`.
