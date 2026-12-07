# Migration parity report

Connected project `svxmlejmhlocsjjtftxd` was inspected using read-only Management API queries on 2026-12-04. The app schema comparison uses the repository [comparator](../../database/inspection/compare-schema.mjs). Captures are local under `.tmp/phase1-hosted`, outside Git. The comparator reads columns, indexes, constraints, routines, triggers, policies and grants and never generates migration SQL.

| Dimension | Result |
|---|---|
| Relations | 45 canonical tables versus 53 hosted. An extra/missing relation pair can represent a legacy name or hosted-only feature, so this is not a removal list. |
| Custom routines | 24 canonical versus 33 hosted in the captured comparison. |
| Structural and ACL comparison | 663 structural and 554 environment-sensitive grant differences in the final local report. Treat name/hash/platform differences as evidence to reconcile, not as confirmed regressions. |
| Migration history | Hosted tracker contains 17 entries. Local logical migrations and Supabase recorded versions differ. The existing known mappings include invoice overlap `20261130000600 → 20261201154505` and product overlap `20261201000200 → 20261201160638`. |
| Edge metadata | `ai` v11, `zatca` v3, `manage-users` v2 and `make-server-49449ec8` v4 were active with JWT verification enabled in published metadata. Bundle equivalence and invocation health remain separate checks. |
| Unpublished work | The current working tree and previously published review branches contain additional migration proposals and hosted-version records. They were excluded from this branch's release baseline. Compare evidence by function/policy and hash before any adoption. |

## Local changes and rollout boundary

- `20261204000100` pins `business_can_access` without changing EXECUTE or its business rules.
- `20261204000200` changes the identified error-only legacy checkout overload to SECURITY INVOKER when the reviewed body matches. Fresh installations without this overload proceed without changes.
- `20261204000300` enables the already-defined RLS policies on `leave_types` and `product_categories` where present. Hosted already has RLS enabled on all public tables. Validate client behavior on an isolated hosted-equivalent baseline before seeking approval to apply.

Open reconciliation work includes historical identities, hosted-only tables, storage/auth parity and exact Edge bundle matching. No hosted migration was applied.

## Phase 1B.1 refresh

Fresh read-only metadata and clean comparison reproduced **663 structural differences**, **554 grant differences**, and **45 local / 53 hosted public tables**. The [machine-readable manifest](SCHEMA_PARITY_MANIFEST.json) includes one categorized entry per reported difference and no SQL or raw definitions. Categories distinguish observed security/control changes from differences still requiring disposition. They do not establish that an individual grant is safe to remove.

All 53 hosted public tables still have RLS enabled. Storage catalog metadata, settings and Edge versions were reviewed separately. Complete cross-schema roles and inheritance, extension parity, Auth and Storage dependencies, and exact hosted Edge bundles are unresolved. Use the [remediation plan](MIGRATION_REMEDIATION_PLAN.md) before proposing any further schema changes.

## Sprint 1 environment-parity branch

Replayed two reviewed SQL files against a clean local catalog and a synthetic legacy KV table. The current branch changes the local schema only. Comparing against the Phase 1B.1 hosted metadata capture, structural differences moved **663 → 662**. Grant differences stayed **554 → 554** and table counts stayed **45 local / 53 hosted**.

| Difference and cause | Local correction | Evidence and dependency |
|---|---|---|
| `integration_usage.erpx_internal_client_deny` was missing locally. Hosted migration was recorded as `20261130123956` and its local counterpart was absent from the approved branch. | Restore `20261130000100_add_internal_table_client_deny_policies.sql`, preserving RLS and explicit restrictive denial for both client roles. | The catalog difference disappears. Clean installation and reapply both pass. Requires the core integration quota migration for `integration_usage`; other tables are optional. Existing quota tests run in CI. |
| Five legacy internal table names have no fresh-install table to modify. Hosted grant hardening is recorded as `20261129174629`. | Restore `20261129000100_revoke_internal_table_client_grants.sql` before the policy migration to protect legacy upgrade paths. | A synthetic legacy KV relation starts with client SELECT and TRUNCATE. Both are gone after replay, while service-role writing and reading work. Clean catalog grant difference count stays unchanged because fresh installs lack these relations. No table or user data was copied. |

The original catalog manifest remains the baseline. Use the existing comparator to regenerate local evidence after either migration changes. For recovery on a legacy staging clone, capture each target relation's effective and explicit ACL and policy definitions, then restore only the privileges and policies verified in that clone under a separate approval. The two local migrations contain no data transformations.

For full isolation use the checked-in `supabase/config.toml` and run `supabase start` from this worktree with a Docker-compatible daemon and Supabase CLI available. Confirm all returned service URLs are loopback and that API schemas exclude `erpx_private` before running integration fixtures. This session had neither Docker nor the Supabase CLI available. The owner must provide a machine with those tools and container image access, or an approved equivalent isolated stack. Auth, Storage object, Edge and hosted-only relation parity remain open.

## Sprint 2

Restored local migration `20261129000200_restrict_advisor_confirmed_grants.sql`, already recorded in the hosted migration history as `20261129175941`. The canonical baseline removes two unconditional client insertion policies and unnecessary direct grants. The local replay verified the client notification INSERT denial, the service INSERT grant and authenticated execution of `business_can_access`. Compared with the same read-only hosted catalog, structural differences moved **662 → 660** and grant differences **554 → 546**. The removed structural difference identifiers were `notifications.System can create notifications` and `audit_logs.System can insert audit logs`.

The eight-table net difference still comprises 13 hosted-only and five local-only public relations. Hosted-only includes older HR, membership, inventory and KV models. Local-only includes leave and prepared ZATCA relations. Preserve the unmatched relations pending verified app and migration-history dependencies. The financial controls branch is independently based on the reviewed finance commit. No staged or hosted financial migration was applied.


## Sprint 2B local-only recovery (2026-12-05)

The frozen input remains `.tmp/phase1-hosted/catalog.json`, captured read-only on
2026-12-04 at 15:46:50.65664 UTC, PostgreSQL 17.11. This sprint made **no hosted
query, deployment or mutation**. The original dirty worktree is not the target.
Changes belong to `phase1/environment-parity`, isolated at `.tmp/phase1-parity`.
The integrated local Supabase target is `erpx-ai-sprint2b-20261205` (API 56321,
DB 56322); actual runtime acceptance is a separate gate from the embedded tests.

### Table-gap disposition and provenance

The original **eight-table net gap is 13 hosted-only minus five local-only**,
not a list of eight missing definitions. The decision is dependency based:

| Objects | Verified provenance / consumers | Canonical disposition and security |
|---|---|---|
| `profiles`, `tenants`, `user_roles`, `user_tenants` | Frozen catalog column/FK metadata; historical `database/migrations/001_rbac_schema.sql`; target-specific onboarding and role-retirement dependencies. Historical RBAC file is not replayed wholesale because its global-role layout conflicts with canonical company roles. | Recover minimal verified shapes in `20261205009000_environment_parity_identity.sql`. Auth identity remains `auth.users.id = users.id`. Server triggers mirror canonical primary memberships. Tenant ID is deterministic for new canonical companies. Only active self/company SELECT is granted; client writes and trigger EXECUTE are denied. |
| `permissions`, `role_permissions` | Frozen catalog; `adminDirectoryService` queries relational mappings alongside role JSON grants. | Recover exact key/FK shapes and read-only catalog paths. Self-only role/permission RPCs use the primary role ID, preventing name collisions or stale secondary links from elevating access. Unknown permission keys are preserved. No end-user grant editor is introduced. |
| `kv_store_49449ec8` | Verified definition and service calls in `supabase/functions/server/kv_store.tsx`; frozen catalog and previously reviewed internal-table hardening. | Recover the two-column key/value table with RLS, restrictive client denial and service-role access. No values copied. |
| `expenses`, `payroll` | Historical `database/schema.sql` and `DEPLOY_TO_SUPABASE.sql`; hosted metadata. Current workflows use `business_records` modules `finance_expenses`/`hr_payroll`. | Intentionally retain absence locally. Copying these would create a second unverified accounting/HR persistence path. Hosted objects are preserved; no retirement or data conversion is authorized by this comparison. |
| `product_batches`, `product_serial_numbers`, `product_supplier_items` | Frozen metadata and internal-deny migration; no active service consumer found in the reviewed source. Literal defaults and status CHECK values are redacted in the snapshot. | Intentionally retain absence rather than invent an inventory tracking subsystem or reconstruct unknown enums. Their hosted client-deny posture remains required if later recovered. No hosted table is altered. |
| `system_settings` | Historical deployment SQL and frozen metadata; no active current settings service consumer. Current company settings use audited `update_company_settings`. | Intentionally absent. Preserve the current company-specific settings authority; do not copy potentially secret legacy configuration rows or restore broad grants. |
| Local-only `leave_types`, `leave_requests` | Canonical core migration and reference-table RLS remediation. Current HR workflow is the business-record module; these canonical reference relations remain protected and available for compatibility. | Retain, with RLS. Their absence from the hosted capture does not authorize hosted installation or local deletion. |
| Local-only `zatca_preparation_units`, `zatca_preparation_buyers`, `zatca_prepared_standard_documents` | `20261126000200_local_standard_invoice_preparation.sql`; prepared XML service and ZATCA function dependencies. | Retain the local preparation workflow and its existing restrictions. It is not proof of external ZATCA approval or hosted availability. |

### Measured metadata comparison

Using the **same comparator and frozen hosted capture**, the branch-only PGlite
comparison changed as follows (before importing the separate financial engine):

| Dimension | Before `a5e4b67` | After 09000/09010 |
|---|---:|---:|
| Public relations | 45 | 52 |
| Frozen hosted relations | 53 | 53 |
| Unmatched public relations, both directions | 18 | 11 |
| Structural differences, raw | 660 | 674 |
| Grant differences, raw | 546 | 482 |
| Custom public routines | 24 | 28 |

The raw structural count **increased** and is not reported as resolved parity.
New controlled identity triggers/RPC semantics and explicit PostgreSQL 18 NOT
NULL constraint objects add differences against the PostgreSQL 17 snapshot.
Seven missing relations, `companies.tenant_id`, its FK, `roles.status` and the
missing self-RBAC RPC signatures were recovered. Six hosted-only and five
local-only relations remain intentional in this scope. Financial Sprint 2B adds
its own local objects and must be measured separately in the integrated target.
The exact classified entries are preserved in
[SCHEMA_PARITY_MANIFEST_SPRINT_2B.json](SCHEMA_PARITY_MANIFEST_SPRINT_2B.json).
A matched name is not proof of definition equivalence; defaults, indexes, ACLs,
platform extensions and migration-version aliases remain explicitly reviewable.

Reproduce without any hosted connection:

```powershell
node database/inspection/compare-schema.mjs ../phase1-hosted/catalog.json .tmp/parity-sprint2b.json
node database/inspection/classify-phase1-parity.mjs ../phase1-hosted/parity-sprint2.json .tmp/parity-sprint2b.json docs/infrastructure/SCHEMA_PARITY_MANIFEST_SPRINT_2B.json
node database/tests/environment-parity-security.mjs
```

For an actual PostgreSQL 17 comparison, capture the isolated local catalog using
`schema-audit.sql` and use exported `compareCatalogs(localCatalog, frozenHosted)`.
Keep this result separate from PGlite-derived counts so engine differences do
not masquerade as migrated business behavior.

### Auth, Storage, Edge and privilege boundary

- 09000 recovers Auth FKs and mirrors only canonical server-controlled identities.
  Client JWT metadata never grants company membership or roles. Existing primary
  role-retirement behavior is retained. Secondary role links remain metadata and
  do not add privileges in this canonical installation; this is an intentional
  difference from the hosted legacy multi-role union.
- 09010 installs private `erpx-private-documents` Storage policies on the **actual
  Storage schema**. Keys encode `company UUID / branch UUID / file`; active
  company, role, assigned branch, documents permission and upload ownership are
  checked. Bucket metadata never makes objects public. The private policy helper
  is not in the exposed API schemas; authenticated EXECUTE is limited to what
  object RLS requires.
- If `storage.objects` is absent (PGlite), the migration emits a notice. This is
  **not Storage acceptance**. The actual service harness requires the bucket,
  uploads/downloads bytes, signed URLs, deletion and isolation; a skipped DDL
  path cannot satisfy that gate.
- Edge authentication now verifies active role and assigned active branch for
  all integrations. ZATCA additionally checks the invoice branch. Provider
  credentials remain unset in the isolated harness; no external financial data,
  AI generation, email provider or ZATCA request is performed.
- Broad hosted grants/defaults are not copied. New identity tables grant clients
  SELECT only under scoped RLS; the KV table denies client access. Trigger
  functions deny client EXECUTE. Existing service-role maintenance is preserved.

### Local verification recorded before service acceptance

The original database suites still pass: transactions 24, business workflows 9,
role security 15, security parity 17 (**65**). Environment parity replay and the
release-boundary archive test also passed, with **52/52** RLS tables and a
2.04-second synthetic restore (10 units, one movement, one balanced journal).
The new security contract suite passed **16** checks; its platform-shaped Storage
SQL fixture does not claim real object API or GoTrue evidence. Six offline
harness guard tests pass. The actual runtime report, when run against the
verified local marker, is `.tmp/infrastructure/local-auth-storage-edge-report.json`.
Until that report exists and passes, actual Auth/Storage/Edge acceptance remains
**not executed**, regardless of these embedded and contract results.


### Branch fences checkpoint (09020)

`20261205009020_environment_parity_branch_fences.sql` adds restrictive branch
policies for invoice, sale, payment and invoice-line access. Assigned users must
match the document's active branch; only companywide profiles (`branch_id IS
NULL`) can view multiple active branches. New draft inserts inherit the trusted
actor branch when omitted. Existing document company/branch cannot be changed
by an authenticated caller. Parent invoice/sale references must have matching
company and branch. Scoped server entry guards run before invoice-issuance or
receipt replay returns, locking the invoice before checking access. This avoids
an idempotency path disclosing an out-of-scope financial record. The later
financial account-mapping migration preserves these guards.

The branch checkpoint raw PGlite comparison is **681 structural / 482 grants**,
**52 local / 53 frozen hosted relations**, with **11 unmatched relations**.
The manifest above now includes this checkpoint. Actual native PostgreSQL 17
before/after counts are recorded separately after the isolated stack replay.
The structural increase is disclosed; it is not evidence of unresolved security
being silently copied from hosted grants.

The new contract suite now passes **16** checks, including direct branch RLS,
parent-line visibility, immutable branch, invoice/receipt entry guards and
companywide versus assigned-branch behavior. All **65** historical database
checks pass after this change. One old test now asserts SQLSTATE `42501` instead
of the previous permission-error wording because the earlier branch entry guard
correctly denies the same foreign-company request. No denial test was removed.

### Native PostgreSQL 17 and actual-service evidence

The integrated Docker stack is PostgreSQL **17.12**, compared offline to the
same frozen PostgreSQL **17.11** hosted catalog. Read-only native captures are
kept separate from the PGlite/PostgreSQL 18 comparison above:

| Dimension | Native baseline | Integrated after 35 migrations |
|---|---:|---:|
| Public relations | 46 | 71 |
| Frozen hosted relations | 53 | 53 |
| Structural differences, raw | 434 | 490 |
| Grant differences, raw | 388 | 541 |
| Custom public routines | 36 | 68 |

The native baseline already includes `financial_periods`, explaining its 46
versus the branch-only 45 tables. Seven recovered identity/KV tables and 18
additional financial-engine relations account for the integrated increase.
The final financial engine has 19 local-only relations including the existing
`financial_periods`; these are intentional new capabilities, not objects to
delete to make a metadata counter zero. The six legacy hosted-only relations
listed above remain intentionally absent; the five prior canonical-only
relations remain. Raw grant and structural differences are **not zero**, and
changed function hashes are not a claim of semantic equivalence. Evidence:
`.tmp/infrastructure/native-catalog-before.json`,
`native-catalog-after-35.json`, `native-parity-before.json`, and
`native-parity-after-35.json` in the isolated integrated target. The prior
migration-33 and migration-34 captures remain preserved. The exact 33-to-34 delta is one
`receivable_aging(uuid,date,uuid)` definition hash, with **zero grant or relation
changes**. `native-delta-33-34.json` records this distinction; raw aggregate
comparison counts happen to remain identical at 492/541 and must not obscure
the changed routine.

The final 34-to-35 capture measured exactly **three changed routine objects**
and **zero grant or relation changes**: `set_updated_at()` and
`update_updated_at_column()` changed definition/search-path configuration;
`update_company_settings(uuid,text,text,text,text,text)` changed definition and
the search-path configuration hash. The timestamp helpers now have a pinned
search path, and settings authorization uses the active-company gate. The
optional `generate_product_item_code()` function is **absent** from this native
installation; no optional generator was fabricated or installed. Its conditional
hardening path is not a native object-equivalence result. The measured final
comparison is **490 structural / 541 grant differences**, **71 local / 53 frozen
relations**, and **68 local / 33 frozen custom routines**. See
`native-delta-34-35.json` for the exact three-object delta. No new hosted capture
was queried. A later migration requires its own final capture.

Actual GoTrue/REST/Storage/Edge acceptance **passed 10/10 groups** on
2026-12-05, 19:15:27.957–19:17:39.045 UTC. The runner used **17 actual Auth
sessions**, actual signup/password login/refresh/logout, primary-role demotion,
forged metadata denial, company and branch isolation, and private Storage
upload/download/SHA-256/signed URL/deletion. It required exact owned DB/API
Docker labels, network, loopback bindings and the private synthetic marker.
No JWT was minted by the test. The actual issued token expired at 19:17:04 UTC;
at 19:17:39 UTC PostgREST returned **401**, and GoTrue returned **403 bad_jwt**.
The latter is the explicit behavior of the installed `gotrue:v2.199.0`, whose
JWT parser has no extra leeway option and maps failed claims verification to a
forbidden response. The test requires this exact error, never a successful
identity response. [GoTrue verification source](https://github.com/supabase/auth/blob/v2.199.0/internal/api/auth.go#L99-L125)

Native existing AI tool authorization also passed **137 assertions** using
those real Auth identities and actual local database reads: invoice tools hide
foreign company/branch data, cashier tools remain limited, unsupported financial
write tools are rejected, and journal counts remain unchanged. This is separate
from the provider-unconfigured Edge response. Edge HTTP checks also cover
anonymous/unowned/inactive-role/inactive-branch and ZATCA invoice scope denial.
No AI provider or ZATCA transport was invoked. The safe result is
`.tmp/infrastructure/local-auth-storage-edge-report.json`; it contains counts,
statuses and timestamps, never tokens, passwords or raw provider payloads.

Recovery application proof is a separate gate. The prepared
`scripts/local-recovery-acceptance.mjs --prepare-storage --config
.tmp/infrastructure/local-runtime.private.json` requires passed financial
acceptance and uploads one static nonsecret private document with the sealed
financial actor's real session before backup. After root restores the owned DR
stack, `--run --config .tmp/infrastructure/recovery/local-runtime.private.json`
is restricted to API 57321 and verifies original password logins and real Auth
Storage bytes/signed URL/isolation. It also reads the actual financial workspace,
zero-difference reconciliation and stock, then repeats the original completed
opening-post request with its **same key and original version**. Independent
read-only DR SQL must still show bank 10,125 SAR, trial-balance debits/credits
12,450 SAR each, seven posted journals, quantity 10 and one receipt. The exact
before/after journal fingerprint and counts must remain unchanged. Its **nine
offline guard tests pass**, including sanitized Storage failure diagnostics;
preparation alone does not establish a successful restore. Neither mode starts,
stops or restores a service. Original hosted data and production remain untouched.

The actual DR application run **passed all seven groups** on 2026-12-06,
13:44:21.658–13:44:23.386 UTC, after the root-controlled full restore and service
health checks. All three original sealed actors logged in with real GoTrue
password sessions. The financial actor downloaded the original private file:
**77 expected / 77 received bytes**, SHA-256 matched; its signed URL also returned
matching bytes. Anonymous access and access to an existing foreign-company
object/signature were denied. Actual financial workspace, reconciliation and
stock reads passed. One replay of the original completed opening command kept
the complete journal fingerprint, journal counts and stock evidence unchanged.
Bank remained **10,125 SAR**, both trial-balance sides **12,450 SAR**, posted
journals **7**, and inventory **10**. The matching-company/run evidence is
`.tmp/infrastructure/recovery/application-report.json` (`passed:true`).

The root-controlled physical restore report records **9.95 seconds**, **112
matching table fingerprints**, **two sequence states** and the independently
verified Storage byte archive. The first restore attempt failed; subsequent
successful physical and application evidence is retained separately. Raw
catalog hashes differ only in the reviewed representation changes described in
[RECOVERY_CATALOG_EQUIVALENCE.md](RECOVERY_CATALOG_EQUIVALENCE.md). The initial
application attempt passed login and failed Storage; the later run above passed
after services were resumed and verified healthy, without changing object
permissions, credentials or tenant identity. These results do not authorize a
hosted migration or commercial release.

### Historical browser regression, explicitly mocked

The integrated frontend also passed the unchanged historical coverage counts:
**9/9 security checks**, **60/60 route cases**, **23/23 interactions**, and
**1/1 document-printing/PDF workflow**. The quick UI report records 40
screenshots, zero unknown remote requests, zero unexpected operations and zero
page errors. These checks use `envDir:false`, synthetic Auth/HTTP responses or
the explicit local demo/missing-configuration branches; they are separate from
actual GoTrue, Storage and database acceptance above.

The first quick run retained all 60 route passes but failed two financial
interactions because the historical mock rejected the new read-only
`financial_workspace` and `financial_receivable_aging` contracts and expected a
link where the new AR table renders a cell. Its original report is retained as
`.tmp/ui-redesign/report-before-sprint2b-adapter.json`. The adapter admits only
the same synthetic company and exact read arguments, supplies a complete native
workspace response, and checks the exact invoice cell, outstanding amount,
remaining invoicing link and overflow. No interaction or failure assertion was
removed and no frontend was changed. Final evidence is
`.tmp/historical-browser-summary.json`, `.tmp/ui-redesign/report.json`,
`.tmp/security-smoke/report.json`, `.tmp/document-printing/report.json` and the
local `invoice.pdf` in the document-printing directory.
