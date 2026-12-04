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
