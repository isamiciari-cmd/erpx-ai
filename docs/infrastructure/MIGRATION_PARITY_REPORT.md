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
