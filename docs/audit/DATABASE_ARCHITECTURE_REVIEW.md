# ERPX-AI database architecture review

## Catalog and authority

Read-only hosted catalog snapshot on 2026-12-04 for project `svxmlejmhlocsjjtftxd` returned **53 public tables, 53 with RLS, 125 policies, 33 public routines, 275 public constraints and 30 non-internal triggers attached to public relations**. The migration tracker returned 17 versions. A fresh local baseline is defined by the repository migrations. The hosted deployment includes separately recorded migration IDs. No table payloads, Auth user records or application secrets were read. The local metadata-only capture is at `.tmp/phase0-hosted-metadata.json`.

The invoice overlap change maps local `20261130000600` to hosted `20261201154505`. The product overlap change maps local `20261201000200` to hosted `20261201160638`. The historical entries and December local migration files must be reconciled by definition, checksum and policy effect before any future rollout. A clean local database and the hosted schema have different migration histories.

| Boundary | Evidence and release concern |
|---|---|
| Tenant, user, branch and role | Canonical companies, branches, users and roles, with optional legacy memberships on upgraded systems. Derive caller via auth.uid and company via scoped helpers. Review old role names, duplicate grants and current-company refresh behavior before enabling new operations. [Core migration](../../supabase/migrations/20261022000100_core.sql) · [Role changes](../../supabase/migrations/20261123000100_retire_replaced_primary_role.sql) |
| Invoice and POS | Issuance and checkout use server-calculated totals. Checkout validates the shift and locks stock before creating linked records. Unique constraints, request keys and the shift row lock guard against repeated or concurrent actions. Check that historical overloaded signatures cannot bypass the canonical entry point before adjusting their grants. [Sales migration](../../supabase/migrations/20261022000200_transactional_sales.sql) |
| Accounting and inventory | Business records carry version/state checks. Native invoice issue, collection and goods receipt write related records through transaction-scoped commands. Reconcile generic records, native ledger and reports before claiming a full financial close. Verify payment-state trigger, FK tenant protections, balance rounding and account availability. [Business records migration](../../supabase/migrations/20261022000300_business_records.sql) · [Security parity](../../supabase/migrations/20261026000200_security_parity.sql) |
| Tax submissions | Separate canonical source, prepared XML/hash chain and submission status. Store immutable source and official XML artifacts according to applicable acceptance. Test unknown outcomes and preserve counters under retries. [Local preparation](../../supabase/migrations/20261126000200_local_standard_invoice_preparation.sql) · [Simulation](../../supabase/migrations/20261126000300_zatca_simulation_clearance.sql) |
| Printing and attachments | Printed document records bind access to company and authorized scope. Legacy storage and KV paths have distinct retention and policy needs. Check QR resolution for same company, retention, data payload size and authorized reprint. [Document migration](../../supabase/migrations/20261126000100_document_printing.sql) |
| Performance | Hosted results contained 77 overlapping-policy WARN, 21 InitPlan WARN, 63 unindexed-FK INFO and 63 unused-index INFO. The separate draft reproduced removal of 55 warnings locally. Measure impact and preserve effective grants and row outcomes before shipping. [Performance review](../PERFORMANCE_ADVISOR_REVIEW.md) |

## Financial integrity requirements

- Keep period closure and opening journals additive. Corrections should link compensating entries to originals and preserve audit trails. Confirm an accountant-approved treatment for opening inventory, AP and AR allocation, rounding, cash settlement and VAT corrections.
- Assert debit equals credit per posted journal and currency policy. Match receivables/payables by source document, warehouse quantity and valuation to GL, and counted cash to completed shifts. Test both operation orderings and post-commit response loss.
- Maintain an audited provenance map at release time covering the migration file hash, hosted version, effective policies, function grants, and staged rollback/forward-fix instructions. Test restores on isolated infrastructure and verify accounting parity after restore.

References: [catalog SQL](../../database/inspection/schema-audit.sql), [canonical migration plan](../../database/migration-plan.mjs), [transactions suite](../../database/tests/transactions.mjs), [architecture decisions and dependencies](../roadmap/DEVELOPMENT_ROADMAP.md).
