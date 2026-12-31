# @pragmatic-tech-ai/pragmatic-realm-cloudflare

Cloudflare-backed platform adapters, the Cloudflare sibling of `pragmatic-realm-aws` /
`pragmatic-realm-gcp` / `pragmatic-realm-azure`:

- **R2ObjectStore** — an `IStorage` over Cloudflare R2 (behind an injectable `IR2Bucket` seam), reached
  through R2's S3-compatible API. This is the blob backend for the self-hosted OCI registry (Zot /
  Distribution) and anything else that needs object storage with Cloudflare's `$0` egress.
- **R2StorageProviderRegistry** — one isolated `R2ObjectStore` per location, keyed by object-key prefix
  within a single R2 bucket (mirrors `S3StorageProviderRegistry`).
- **CloudflareDnsClient** — zone and record operations (`ListZones`, `FindZoneId`, `ListRecords`,
  `CreateRecord`, `UpdateRecord`, `DeleteRecord`, `UpsertRecord`) over the Cloudflare v4 API, behind an
  injectable `ICloudflareApi` transport seam.
- **CloudflareCloudBackends** — the `Storage` + `Dns` bundle assembled from config, with injectable
  SDK/transport construction (defaults build the real clients).

Each adapter is constructed over an injectable client seam so it is unit-testable without a network; the
`Real*` wrappers own the `@aws-sdk/client-s3` client (pointed at the R2 endpoint) and the `fetch`-based
Cloudflare transport.

## Scope

Cloudflare is used here for **object storage (R2)** and **DNS**. Unlike the AWS/GCP/Azure realms, Cloudflare
is **not** a managed-Postgres or secret-manager provider in this architecture, so this package exposes no SQL
session or secret store — those stay on the provider that hosts the control-plane database. `CloudflareCloudBackends`
rides alongside for storage and DNS.

TLS is handled at Cloudflare's edge automatically and has no adapter interface to implement here.

R2 is S3-compatible, so the storage adapter mirrors `pragmatic-realm-aws` one-for-one; only the client
construction differs (R2 endpoint `https://<account>.r2.cloudflarestorage.com`, region `auto`, R2 access-key
credentials).

## Build & test

```
npm install
npx tsc -p tsconfig.build.json --noEmit
npx tsx --test "src/**/*.test.ts"
```

Emulator/live tests are opt-in and skip cleanly when their env var is unset — the default run needs no
Docker or Cloudflare account. See `docker-compose.emulators.yml` for launching MinIO (an S3/R2 emulator) and
the `PRAGMATIC_TEST_R2_*` variables the gated tests read.

LOCAL repository (no remote).
