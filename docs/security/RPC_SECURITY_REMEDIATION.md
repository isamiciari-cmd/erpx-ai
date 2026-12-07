# Phase 1A/1B RPC review

Read-only catalog and Advisor on 2026-12-04 confirmed 17 public authenticated-callable SECURITY DEFINER signatures. For all 17, effective EXECUTE was denied to anon and allowed to authenticated and service_role. Hosted bodies, search paths, Edge versions and local source callers were compared. External callers and hosted execution traces were unavailable. Raw metadata is retained locally under `.tmp/phase1-hosted`.

| Hosted signature | Callers and validation boundary | Disposition |
|---|---|---|
| `business_can_access(uuid,text,boolean)` | Business RLS and finance/inventory RPCs. Caller UID, company, active role and module permission. | Keep definer to resolve policy-backed identity and avoid recursive RLS. Local migration `20261204000100` pins the qualified implementation to an empty search path. |
| `close_pos_shift(uuid,numeric)` | `salesService` closes the caller's open shift using its ID and closing amount. | Keep definer for locked transition and financial state. Recheck cash boundaries and simultaneous checkout. |
| `complete_pos_sale(uuid,uuid,uuid,uuid,text,uuid,jsonb,numeric,text,uuid,uuid)` | `salesService` sends actor, company/branch, items and stable key. Server validates scope and locks shift/stock. | Keep definer for atomic checkout. Existing tests cover scope and replay. |
| `complete_pos_sale(uuid,uuid,uuid,uuid,text,jsonb,uuid,numeric,text)` | No supported browser caller found. Hosted body always raises SQLSTATE 22023 with an upgrade message. | Local `20261204000200` makes only the reviewed error-only signature invoker, preserving EXECUTE and its error. Drift aborts the migration. |
| `consume_integration_quota(text)` | Historical integration endpoint. Validates active user/company/role and branch-qualified cashier for AI. The newer Edge-only quota path was previously staged. | Keep current grant until both deployed Edge paths are verified and rollback is rehearsed. Client invoker would require writes to internal usage. |
| `get_user_company_id()` | Session-scoped company lookup used by predicates and authorization RPCs. No client-supplied identity. | Keep definer for nonrecursive identity reads. Pin already empty. |
| `get_user_permissions(uuid)` | Session loader, authorized diagnostics and permission helpers. Hosted query enforces self UID and active company, scoped role IDs. | Keep definer for restricted role/permission graph. Verify stale memberships in staging. |
| `get_user_roles(uuid)` | Session hydration and diagnostics. Hosted self ID and active company/role constraints. | Keep definer for restricted role graph and legacy role grant compatibility. |
| `issue_invoice(uuid)` | Receivables service and prepared issuance. Scoped existing draft/lines, checks status before journal write. | Keep definer for posting, locked state and journal writes. Continue missing-field/concurrency/foreign-product tests. |
| `receive_stock(uuid,uuid,uuid,integer,text,uuid)` | Inventory UI, inventory module permission, active company product and warehouse, positive quantity, reference and request key. | Keep definer for stock/movement/clearing journal. Isolated restore test repeats replay. |
| `record_invoice_payment(uuid,numeric,text,text,uuid)` | Receivables service and assistant receipt workflow. Finance checks, same-company invoice, payment state and amount validation. | Keep definer for settlement and journal. Test parallel and repeated commits. |
| `register_company_account(text,text,text,text,text,text,text,text,text,text,text,text,text,text,integer,integer,jsonb,text,text,text)` | Registration service, authenticated actor and verified email/eligible registration, validated company fields. | Keep definer for bootstrap before tenant membership. Legacy platform dependencies need fidelity testing before changing search path or auth boundary. |
| `save_business_account(uuid,uuid,text,text,text,boolean)` | Ledger service, finance scope and account type/status checks. | Keep definer to enforce accounting account state and referencing journal constraints. |
| `save_business_record(uuid,uuid,integer,jsonb)` | Business records service. Module-scoped ACL, version/state rules, structured fields. | Keep definer to preserve state transition and audit transaction. Review each module allowlist separately. |
| `save_invoice_draft(uuid,uuid,jsonb,date,text,uuid)` | Invoice draft service, company/customer/items/due date/request key. | Keep definer for draft/line write and validation behind RLS. |
| `update_company_settings(uuid,text,text,text,text,text)` | Company settings and tenant UI. Active caller/company and validated account/currency/timezone fields. | Keep definer for controlled settings and audit write. Reuse scope regression in staged acceptance. |
| `user_has_permission(text)` | RLS and RPCs evaluate module permission from caller membership and role. | Keep definer to resolve permissions service-side without recursive policies. Audit known permission keys before adding new roles. |

The hosted paths were empty for the canonical/legacy checkout, shift close, company/role/permission lookups, draft saving and the permission helper. Business commands and the old quota use `public, pg_temp`, and onboarding uses `public`. No production privileges were changed. One warning is removable if the tested legacy-stub change is later approved and applied. The search-path improvement keeps its warning because it still needs definer semantics.

The hosted Auth metadata confirms leaked-password protection is disabled and anonymous sign-ins are disabled. The organization plan lookup returned HTTP 403, so plan entitlement was not verified. Supabase documents leaked-password protection on **Pro or above**. Obtain owner approval for plan/billing and Auth configuration changes, then verify reset, invite and signup behavior in isolated staging. [Supabase password security](https://supabase.com/docs/guides/auth/password-security)

Phase 1B.1 refreshed the read-only Advisor report and found the same 17 warnings. All 17 are owned by `postgres`. The explicit paths and effective EXECUTE matrix above still apply. Branch-sensitive authorization principally concerns checkout, shift closing and cashier integration quota. Stock and financial commands enforce their own company/module and document checks. Verify additional branch-specific product requirements independently before broadening access. The risk of changing a definer function includes removing otherwise prohibited underlying table access or bypassing a serialized operation. The tested legacy exception-only overload remains the sole candidate to remove from the count. [Auth review](AUTH_SECURITY_REVIEW.md) · [Phase 1B.1 tests](../qa/PHASE_1B1_ACCEPTANCE_REPORT.md)


## Sprint 2B local canonical hardening

09000 adds self-only canonical `get_user_roles(uuid)` and
`get_user_permissions(uuid)` while retaining the primary-role authority. The
permission join uses the verified role ID, not a role name shared by other
companies. Client EXECUTE is denied for the new identity mirror triggers;
client writes to membership/grant tables are revoked. An inactive tenant or
role fails the shared company gate immediately. No hosted helper body or ACL
was overwritten.

09020 protects both direct REST and SECURITY DEFINER replay paths for invoices,
sales and payments. `erpx_private.assert_invoice_scope` locks the invoice and
checks the real active company/branch before the existing issuance/receipt
implementation proceeds or returns an idempotent result. It has no client
EXECUTE grant. RLS-only scope helpers have the authenticated EXECUTE necessary
for policies, with `erpx_private` excluded from exposed schemas. Existing
business permissions and financial transaction engines are preserved; no
untrusted request JSON or Auth user metadata supplies a role or company.

Edge `_shared/auth.ts` now checks the assigned role's active status and validates
an assigned branch in its real company before any integration action. ZATCA
requires the invoice to belong to that branch unless the trusted profile is
companywide. This checkpoint adds no AI posting or payment approval tool and
invokes no external provider. Native service proof remains gated on the local
synthetic marker and actual Auth/Storage/Edge execution report.

That native service gate passed on 2026-12-05 at 19:17:39 UTC: 10 groups,
17 actual GoTrue sessions, and 137 existing AI tool assertions using real local
Auth/REST. Cross-company/branch REST and invoice RPC denials, pre-replay scope,
demotion and inactive role/branch checks passed. Unsupported posting/approval/
payment AI tools were denied without changing journal counts. No provider
transport, hosted operation or production privilege change occurred. This is
bounded local evidence; it does not establish hosted parity or certification.

The final native migration-35 catalog confirms the active-company settings gate
and pinned search paths in `update_company_settings`, `set_updated_at` and
`update_updated_at_column`. Only these three routine objects differ from the
migration-34 native capture; effective catalog grant entries and relations do
not change. `generate_product_item_code` is absent natively, so its conditional
legacy hardening is not reported as an installed native feature. The isolated
source catalog remains 71 relations and 68 custom public routines; no hosted
function or privilege was changed by this local inspection.
