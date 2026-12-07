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

Phase 1B.1 added direct HTTP probes through real PostgREST and PostgreSQL for `product_categories` and `leave_types`. Owner, admin, accountant, branch manager, cashier, inventory staff, viewer and basic-member fixtures each have a distinct synthetic JWT in each company. In all 16 sessions, own-company reads succeeded and foreign read/update/delete affected no rows or were denied. Foreign inserts were rejected, and anonymous and expired credentials received HTTP 401. This fixture verifies row scoping with representative labels, while feature-level role permissions and actual demotion are covered by the separate SQL suite. GoTrue signup/refresh, Storage, Edge authorization, complete role/branch behavior and direct HTTP coverage of the other tables remain open. [Execution record](../qa/PHASE_1B1_ACCEPTANCE_REPORT.md)


## Sprint 2B isolated checkpoint

No hosted queries or writes were executed in this sprint. Canonical identity
recovery retains `auth.users.id = users.id`; primary role and active company /
tenant / role state remain server-side authority. Recovered membership tables
are read only to clients. Stale secondary `user_roles` links do not elevate the
canonical primary role. Metadata on an Auth user is not a company membership.

New `environment-parity-security.mjs` passes **16 PGlite SQL contract checks**:
self-only role/permission RPCs; active/inactive tenant and role; immediate
primary-role demotion; client role/membership and KV denial; exact Storage path
ownership, company and branch; read-only Storage writes; invoice/line branch
RLS; immutable branch; invoice/receipt authorization before replay; and the
companywide profile exception. Its `storage` schema is an explicit contract
fixture, not the actual Storage service. All historical **65** database checks
remain passing. `phase1-release-boundaries.mjs` verified 52/52 RLS relations
before the additional branch policy file, preserving its stock and replay drill.

`scripts/local-supabase-acceptance.mjs` is a separate **actual-service** runner.
Default/`--plan` is offline. `--run --config <local-runtime.private.json>` pins
API 127.0.0.1:56321, DB 127.0.0.1:56322 and project
`erpx-ai-sprint2b-20261205`; it requires the exact Docker DB container and
`private.erpx_local_environment` synthetic-only marker before any fixture write.
It uses real GoTrue signup/password/refresh/logout sessions, never generated
JWTs. It waits for actual issued-token expiry plus a 35-second clock-skew margin.
Roles, tenant access, private Storage bytes/SHA-256, signed URLs and Edge
rejections are measured against that stack. Keys/tokens/passwords stay in RAM.
Its six offline guard tests pass, but preparation is **not actual acceptance**.
Only a passed local-auth-storage-edge-report.json can establish those results.
Financial AI write-tool authorization requires the separate existing tool
boundary tests; a provider-unconfigured HTTP 503 alone does not prove that gate.

### Actual local services completed (2026-12-05)

The isolated integrated stack passed **10/10 actual-service groups**, with
**17 real GoTrue sessions**, at 19:17:39 UTC. These establish signup/login,
refresh rotation, logout refresh revocation, expired issued-token rejection,
existing-session demotion, forged Auth metadata denial, own-company reads and
foreign-company/branch REST/RPC denial. The token expired at 19:17:04 UTC; after
the 35-second PostgREST skew margin the observed responses were **REST 401** and
**Auth 403 bad_jwt**, matching the installed Auth v2.199.0 error contract.
No manually signed JWT was used in this runner. Numeric `code:403` cannot mask
the separate `error_code:bad_jwt`; an offline regression checks both supported
response envelopes and rejects a success or unrelated error.

Actual private Storage upload, metadata listing, download byte SHA-256, signed
URL bytes, read-only download, owned deletion, anonymous denial and valid
foreign-company/branch object denials passed. A retained synthetic object is
reserved for the full backup/restore drill; no hosted Storage objects were read.
Actual local Edge HTTP checks reject unauthenticated/unowned/inactive users,
inactive branches and foreign invoices. External provider calls remain **zero**.

The existing AI tool dispatcher additionally passed **137 native assertions**
with real Auth/REST dependencies: primary-role authorization, own invoice reads,
foreign invoice hiding, cashier limitations and financial write-tool rejection.
The before/after journal count is unchanged. Thus financial tool denial is
tested independently of an unavailable provider response. The safe evidence is
`.tmp/infrastructure/local-auth-storage-edge-report.json` in the integrated
worktree; its result is `passed:true`, with no passwords, keys or raw rows.

The recovery application's separate runner has nine offline target/ownership
and sanitized-diagnostics guards. It requires exact DR container
workdir/project/network, loopback 57321/57322 and the restored private marker
before a login. Its actual run **passed 7/7 groups** on 2026-12-06 at 13:44:23 UTC:
three original real GoTrue password logins, positive real Auth private Storage
download (**77/77 bytes**, SHA-256 matched), matching signed URL bytes, anonymous
denial, and denial of download/signature for an independently confirmed existing
foreign-company object. Positive download uses the original financial actor,
not service-role access. The service role only confirms existence of the foreign
fixture before the real actor's denial is tested.

Actual financial workspace/reconciliation/stock reads also passed. The runner
repeated only the original completed opening request (same key/version), with
read-only DR SQL proving identical journal hash/counts and stock: bank 10,125 SAR,
trial balance 12,450 SAR on each side, seven journals, quantity 10. No new opening
entry was created. The passed application report contains matching company and
fixture-run IDs and is a prerequisite to the separately controlled annual-close
harness. Physical recovery and catalog classification remain separate evidence;
neither alone substitutes for these application checks.

The final source catalog after **35 migrations** was captured read-only and
compared offline to the frozen hosted catalog. Relative to migration 34 it has
three routine definition/search-path changes (`update_company_settings`,
`set_updated_at`, `update_updated_at_column`), no new relation or ACL difference,
and no native optional item-code trigger. Historical mocked browser regression
also passes **9 security / 60 routes / 23 interactions / 1 printing workflow**;
it establishes UI regression only and is not relabeled as additional real Auth,
database or external-provider acceptance.
