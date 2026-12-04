# Phase 1 tenant isolation test report

| Scope | What was verified | Boundary |
|---|---|---|
| 53 hosted public tables | Read-only RLS, policy counts and effective SELECT/INSERT/UPDATE/DELETE grants for anon, authenticated and service_role. All 53 public tables had RLS enabled. | Metadata is distinct from a data-path test. No hosted client transactions or table rows were read. |
| 45 canonical public tables | Automated inventory asserts all 45 have RLS after the change. It identified two fresh-install tables with pre-existing policies but RLS disabled, corrected locally. | Full per-role CRUD matrix across all hosted relations remains open. |
| Reference tables | Local fixture with rows in two synthetic companies verifies own select/update, foreign insert denied, foreign update/delete touch zero rows and anon denied. | Covers `leave_types` and `product_categories` with current canonical policies. |
| Financial/entity access | Isolated database suites cover cross-company foreign keys, checkout, cash shifts, invoices, stock and receipt replay. An old manager session loses privileged writes after role change. | No external client/API test of all deployed signatures in this phase. |
| AI and Audit | Isolated previous test tree rerun covers unauthorized quotas, KV access and replay-safe receipt. Policy and audit record checks do not establish current hosted provider availability. | Edge staging and audit retention must be reviewed before go-live. |
| Storage | Read-only catalog found 10 internal Storage relations with RLS enabled and zero explicit policies in that schema. | Bucket/object listing, provider APIs and Storage restore were not exercised. No object data was read. |
| Browser and sessions | Production fails closed in the local browser security harness. Simulated events cover stale session responses, role changes and sign-out. | Real expired JWT and refresh behavior await isolated Supabase Auth and PostgREST acceptance. |

The new boundary test is [phase1-release-boundaries.mjs](../../database/tests/phase1-release-boundaries.mjs). Use [the execution report](../qa/PHASE_1AB_TEST_REPORT.md) for the exact command environment. Authentication hardening and RPC dispositions are tracked in the [RPC review](RPC_SECURITY_REMEDIATION.md).
