# @pragmatic-tech-ai/pragmatic-entitlements-contract

The entitlement statement: what the clients ledger states about one client, sent to the platform admin console over
the mesh. Design: `dev-kit/docs/superpowers/specs/2026-11-20-d2-contracts-design.md`.

- `EntitlementStatement` (schema 2, strict codec; schema 1 still decodes): client id, a nullable `TenantId`,
  `ClientKind` (organisation or person, one model), client name, customer admins (`CentralLoginSubject`: issuer,
  subject, email), a nullable plan id, `EntitlementLimits` (named integer limits; no price: a free plan is a plan
  with its own limits), `EntitlementState` (active or suspended), a `Version` that only grows per scope, and
  `IssuedAt`. Two scopes (`EntitlementScope`): a **client-scope** statement (`TenantId === null`, built with
  `CreateClient`) carries the client's state and its client-wide `tenants` cap; a **tenant-scope** statement
  (`TenantId` set, built with `CreateTenant`) carries one tenant's plan, state and its `hives`/`verified-domains`
  budget, and still names the owning client and its admins. A schema-1 statement decodes as a client scope and
  re-encodes in the current wire form.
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
