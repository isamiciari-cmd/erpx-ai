# ERPX-AI system capability audit

Audit date 2026-12-04. Evidence scope is the Windows checkout at acd5d975d052df757e5d4a31a298d1bd6490bc95 plus pre-existing tracked and untracked work. The dirty working tree, deployed frontend and applied Supabase migrations are different revisions. The production login release previously recorded was 782bddf52ac080ddae66d88bc034723247d90c50. Phase 0 changed documentation only.

**Decision.** The one-branch operational pilot has verified technical slices. General commercial release remains blocked pending release-candidate parity, accountant and branch sign-off, and the ZATCA authority evidence applicable to the selected taxpayer and invoice flows. Hosted audit access was metadata-only.

## Status and calculation

- **VERIFIED_COMPLETE** A bounded workflow has evidence across the applicable UI, API, authorization, database effects, business logic, accounting, audit trail and tests. This includes identified historical synthetic acceptance.
- **IMPLEMENTED_NOT_VERIFIED** An operative path exists and one or more evidence layers remain open.
- **PARTIALLY_IMPLEMENTED** Significant capabilities or transitions remain missing or unproven despite working subpaths.
- **NOT_IMPLEMENTED** No operative workflow found. A route shell alone does not count.
- **BLOCKED** External input, field confirmation or approval is required.
- **NOT_APPLICABLE** Excluded from assessed scope. No feature row used this status.
- Score = 100 × VERIFIED_COMPLETE ÷ applicable feature slices, rounded to a whole percent per module. Equal weight per slice. Overall **6/36 = 16.7% verified**. This measures coverage of these assessed slices, not comparative market parity, engineering effort or probability of release.

| # | Module | Verified / applicable | Score | Feature IDs |
|---|---|---:|---:|---|
| 01 | Finance and Accounting | 1/3 | 33% | FIN-01, FIN-02, FIN-03 |
| 02 | Saudi ZATCA Compliance | 0/3 | 0% | ZAT-01, ZAT-02, ZAT-03 |
| 03 | Sales Management | 1/3 | 33% | SAL-01, SAL-02, SAL-03 |
| 04 | Inventory Management | 1/3 | 33% | INV-01, INV-02, INV-03 |
| 05 | Point of Sale | 1/3 | 33% | POS-01, POS-02, POS-03 |
| 06 | Procurement and Suppliers | 0/2 | 0% | BUY-01, BUY-02 |
| 07 | CRM and Customer Loyalty | 1/2 | 50% | CRM-01, CRM-02 |
| 08 | Human Resources | 0/2 | 0% | HR-01, HR-02 |
| 09 | Payroll | 0/2 | 0% | PAY-01, PAY-02 |
| 10 | Business Intelligence and Reporting | 0/2 | 0% | BI-01, BI-02 |
| 11 | AI Intelligence and Automation | 0/3 | 0% | AI-01, AI-02, AI-03 |
| 12 | Manufacturing | 0/1 | 0% | MFG-01 |
| 13 | Project Management | 0/1 | 0% | PRJ-01 |
| 14 | E-Commerce Integrations | 0/1 | 0% | ECM-01 |
| 15 | Workflow and Document Management | 0/2 | 0% | DOC-01, DOC-02 |
| 16 | Platform Administration and Security | 1/3 | 33% | SEC-01, SEC-02, SEC-03 |

## Architecture and route inventory

React, TypeScript and Vite compose public, cashier, workspace and administrator routes. The app lazy-loads views. Frontend services wrap the Supabase client and RPC boundaries. Source under src/domain owns calculation, validation, AI and ZATCA logic. The business-records UI shares reusable ledger and record components. Historical mock screens and src/imports provide design context. ERPX is legacy source and no installable mobile build was validated.

- Public routes — /, /forgot-password, /login, /oauth/consent, /register, /registration-success, /reset-password.
- Authenticated route declarations — /admin/audit-logs, /admin/auth-docs, /admin/automation, /admin/control-tower, /admin/developer-mode, /admin/emergency-access, /admin/metrics, /admin/permissions-matrix, /admin/roles, /admin/studio, /admin/supabase-diagnostic, /admin/tenants, /admin/usage, /admin/users, /admin/webhooks, /ai/alerts, /ai/assistant, /ai/predictions, /ai/recommendations, /bms/cctv, /bms/energy, /cashier/pos, /crm, /dashboard, /design-system, /executive, /field-service, /finance/accounting, /finance/accounts-payable, /finance/accounts-receivable, /finance/ai-assistant, /finance/budgets, /finance/cash-bank, /finance/currency, /finance/dashboard, /finance/expenses, /finance/fixed-assets, /finance/general-ledger, /finance/invoicing, /finance/journal-entries, /finance/reports, /finance/trial-balance, /finance/vat-tax, /finance/zatca, /food-delivery, /helpdesk, /hr/ai-assistant, /hr/attendance, /hr/dashboard, /hr/employees, /hr/leaves, /hr/payroll, /hr/recruitment, /hr/reports, /inventory, /inventory/manage, /mrp, /plm, /pos, /printed-documents/:id, /projects, /purchase, /reports, /sales, /settings, /subscriptions, /system/permissions, /system/users, /timesheets.
- Cashier uses /cashier/pos, and /pos exists inside the workspace. Fallback routes redirect. CRM, subscriptions, MRP, PLM, projects, timesheets, field service and helpdesk use generic views. BMS and food delivery surfaces have no verified production integration in this audit. [Route definitions](../../src/app/App.tsx)

## Feature evidence register

The register covers the commercially relevant feature slices of all 16 modules. UI and table existence establish inventory only. See the [backlog](../roadmap/PRODUCT_BACKLOG.md) for the missing evidence and acceptance criteria.

| ID | Capability | Status | Evidence |
|---|---|---|---|
| FIN-01 | Issue standalone invoice and collect two instalments | VERIFIED_COMPLETE | [src/app/pages/InvoicingPage.tsx](../../src/app/pages/InvoicingPage.tsx) / [src/services/invoiceDraftService.ts](../../src/services/invoiceDraftService.ts) / [supabase/migrations/20261022000300_business_records.sql](../../supabase/migrations/20261022000300_business_records.sql) / [docs/IMPLEMENTATION_STATUS.md](../../docs/IMPLEMENTATION_STATUS.md) / [database/tests/transactions.mjs](../../database/tests/transactions.mjs) |
| FIN-02 | Opening balances, journal close and reversals | PARTIALLY_IMPLEMENTED | [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) / [docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md](../../docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md) / [database/tests/business-workflows.mjs](../../database/tests/business-workflows.mjs) |
| FIN-03 | Supplier liabilities, bank reconciliation and VAT reporting | PARTIALLY_IMPLEMENTED | [src/app/pages/finance](../../src/app/pages/finance) / [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) / [supabase/migrations/20261022000300_business_records.sql](../../supabase/migrations/20261022000300_business_records.sql) |
| ZAT-01 | Standard invoice preparation and external clearance | BLOCKED | [docs/ZATCA_PHASE2_LOCAL.md](../../docs/ZATCA_PHASE2_LOCAL.md) / [supabase/functions/zatca/index.ts](../../supabase/functions/zatca/index.ts) / [supabase/functions/_shared/zatcaStandardXml.ts](../../supabase/functions/_shared/zatcaStandardXml.ts) / [database/tests/zatca-simulation-clearance.mjs](../../database/tests/zatca-simulation-clearance.mjs) |
| ZAT-02 | Simplified POS reporting, signing and certificate lifecycle | PARTIALLY_IMPLEMENTED | [supabase/functions/zatca/index.ts](../../supabase/functions/zatca/index.ts) / [src/domain/zatca](../../src/domain/zatca) / [supabase/migrations/20261022000500_zatca_submissions.sql](../../supabase/migrations/20261022000500_zatca_submissions.sql) |
| ZAT-03 | Credit/debit notes and regulated retention/export | PARTIALLY_IMPLEMENTED | [src/domain/invoicing](../../src/domain/invoicing) / [src/domain/zatca](../../src/domain/zatca) / [docs/ZATCA_PHASE2_LOCAL.md](../../docs/ZATCA_PHASE2_LOCAL.md) |
| SAL-01 | Draft, issue and list a standard sales invoice | VERIFIED_COMPLETE | [src/app/pages/InvoicingPage.tsx](../../src/app/pages/InvoicingPage.tsx) / [src/services/invoiceDraftService.ts](../../src/services/invoiceDraftService.ts) / [database/tests/transactions.mjs](../../database/tests/transactions.mjs) / [docs/IMPLEMENTATION_STATUS.md](../../docs/IMPLEMENTATION_STATUS.md) |
| SAL-02 | Quote to order, delivery, then invoice | PARTIALLY_IMPLEMENTED | [src/app/pages/SalesPage.tsx](../../src/app/pages/SalesPage.tsx) / [supabase/migrations/20261022000100_core.sql](../../supabase/migrations/20261022000100_core.sql) / [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) |
| SAL-03 | Price policies, discounts and returns reconciliation | PARTIALLY_IMPLEMENTED | [src/domain/invoicing](../../src/domain/invoicing) / [src/services/salesService.ts](../../src/services/salesService.ts) / [docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md](../../docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md) |
| INV-01 | Receive stock and deduct one warehouse on sale | VERIFIED_COMPLETE | [src/services/businessInventoryService.ts](../../src/services/businessInventoryService.ts) / [src/services/inventoryService.ts](../../src/services/inventoryService.ts) / [database/tests/transactions.mjs](../../database/tests/transactions.mjs) / [docs/IMPLEMENTATION_STATUS.md](../../docs/IMPLEMENTATION_STATUS.md) |
| INV-02 | Counts, adjustments, transfers and valuation | PARTIALLY_IMPLEMENTED | [src/app/pages/InventoryManagementPage.tsx](../../src/app/pages/InventoryManagementPage.tsx) / [supabase/migrations/20261022000100_core.sql](../../supabase/migrations/20261022000100_core.sql) / [docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md](../../docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md) |
| INV-03 | Lot/serial traceability and replenishment | PARTIALLY_IMPLEMENTED | [supabase/migrations/20261022000100_core.sql](../../supabase/migrations/20261022000100_core.sql) / [src/services/inventoryService.ts](../../src/services/inventoryService.ts) / [supabase/functions/ai/tools.ts](../../supabase/functions/ai/tools.ts) |
| POS-01 | Cash sale, stock lock, receipt and shift close | VERIFIED_COMPLETE | [src/app/pages/cashier/CashierPOSPage.tsx](../../src/app/pages/cashier/CashierPOSPage.tsx) / [supabase/migrations/20261022000200_transactional_sales.sql](../../supabase/migrations/20261022000200_transactional_sales.sql) / [docs/IMPLEMENTATION_STATUS.md](../../docs/IMPLEMENTATION_STATUS.md) / [database/tests/transactions.mjs](../../database/tests/transactions.mjs) |
| POS-02 | Mixed tenders, refunds and voids | PARTIALLY_IMPLEMENTED | [src/services/salesService.ts](../../src/services/salesService.ts) / [src/app/pages/cashier/CashierPOSPage.tsx](../../src/app/pages/cashier/CashierPOSPage.tsx) / [docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md](../../docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md) |
| POS-03 | Field terminal, Arabic receipts and hardware sign-off | BLOCKED | [src/app/pages/cashier/receipt.ts](../../src/app/pages/cashier/receipt.ts) / [docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md](../../docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md) |
| BUY-01 | Supplier and purchase request approval with stock receipt | PARTIALLY_IMPLEMENTED | [src/app/pages/PurchasesPage.tsx](../../src/app/pages/PurchasesPage.tsx) / [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) / [database/tests/business-workflows.mjs](../../database/tests/business-workflows.mjs) |
| BUY-02 | Three-way matching, supplier returns and landed cost | PARTIALLY_IMPLEMENTED | [supabase/migrations/20261022000100_core.sql](../../supabase/migrations/20261022000100_core.sql) / [src/app/pages/PurchasesPage.tsx](../../src/app/pages/PurchasesPage.tsx) / [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) |
| CRM-01 | Company-scoped customer selection and invoice creation | VERIFIED_COMPLETE | [src/services/customersService.ts](../../src/services/customersService.ts) / [src/services/customersService.test.ts](../../src/services/customersService.test.ts) / [src/app/pages/InvoicingPage.tsx](../../src/app/pages/InvoicingPage.tsx) / [docs/IMPLEMENTATION_STATUS.md](../../docs/IMPLEMENTATION_STATUS.md) |
| CRM-02 | Leads, activities and loyalty points | NOT_IMPLEMENTED | [src/app/App.tsx](../../src/app/App.tsx) CRM GenericPage / [src/services/customersService.ts](../../src/services/customersService.ts) |
| HR-01 | Employee, attendance and leave workflows | PARTIALLY_IMPLEMENTED | [src/app/pages/hr](../../src/app/pages/hr) / [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) / [database/tests/business-workflows.mjs](../../database/tests/business-workflows.mjs) |
| HR-02 | Recruitment, employee records and self-service maturity | PARTIALLY_IMPLEMENTED | [src/app/pages/hr/RecruitmentPage.tsx](../../src/app/pages/hr/RecruitmentPage.tsx) / [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) |
| PAY-01 | Payroll draft/approval, liabilities and payment matching | PARTIALLY_IMPLEMENTED | [src/app/pages/hr/PayrollPage.tsx](../../src/app/pages/hr/PayrollPage.tsx) / [supabase/migrations/20261022000300_business_records.sql](../../supabase/migrations/20261022000300_business_records.sql) / [database/tests/business-workflows.mjs](../../database/tests/business-workflows.mjs) |
| PAY-02 | Saudi payroll regime files and statutory calculations | BLOCKED | [src/app/pages/hr/PayrollPage.tsx](../../src/app/pages/hr/PayrollPage.tsx) / [docs/enterprise/08-ERP-MODULES-ANALYSIS.md](../../docs/enterprise/08-ERP-MODULES-ANALYSIS.md) |
| BI-01 | Operational dashboard and reproducible export | IMPLEMENTED_NOT_VERIFIED | [src/app/pages/DashboardPage.tsx](../../src/app/pages/DashboardPage.tsx) / [src/services/invoicesService.ts](../../src/services/invoicesService.ts) / [docs/PERFORMANCE_ADVISOR_REVIEW.md](../../docs/PERFORMANCE_ADVISOR_REVIEW.md) |
| BI-02 | Management, regulatory and dimensioned financial reporting | PARTIALLY_IMPLEMENTED | [src/app/pages/finance](../../src/app/pages/finance) / [src/app/pages/ExecutiveDashboard.tsx](../../src/app/pages/ExecutiveDashboard.tsx) / [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) |
| AI-01 | Scoped assistant readings with production provider and fallback policy | PARTIALLY_IMPLEMENTED | [supabase/functions/ai/handler.ts](../../supabase/functions/ai/handler.ts) / [supabase/functions/ai/tools.ts](../../supabase/functions/ai/tools.ts) / [src/app/components/AIAssistant.tsx](../../src/app/components/AIAssistant.tsx) / [docs/AI_ARCHITECTURE.md](../../docs/AI_ARCHITECTURE.md) |
| AI-02 | Assistant invoice receipt and purchase draft confirmations | IMPLEMENTED_NOT_VERIFIED | [supabase/functions/ai/tools.ts](../../supabase/functions/ai/tools.ts) / [database/tests/assistant-receipt-race.mjs](../../database/tests/assistant-receipt-race.mjs) / [supabase/functions/ai/README.md](../../supabase/functions/ai/README.md) |
| AI-03 | Forecasting, engineering automation and evaluation | PARTIALLY_IMPLEMENTED | [src/app/pages/AIWorkspacePage.tsx](../../src/app/pages/AIWorkspacePage.tsx) / [docs/AI_ARCHITECTURE.md](../../docs/AI_ARCHITECTURE.md) |
| MFG-01 | BOM, MRP and production work orders | NOT_IMPLEMENTED | [src/app/App.tsx](../../src/app/App.tsx) MRP and PLM GenericPage routes |
| PRJ-01 | Projects, timesheets, job costing and billing | NOT_IMPLEMENTED | [src/app/App.tsx](../../src/app/App.tsx) projects, timesheets and field-service GenericPage routes |
| ECM-01 | Saudi store connector and event synchronization | NOT_IMPLEMENTED | [src/app/App.tsx](../../src/app/App.tsx) admin/webhooks and food-delivery routes / [supabase/functions/server/index.tsx](../../supabase/functions/server/index.tsx) |
| DOC-01 | Printed document templates, QR and controlled sharing | IMPLEMENTED_NOT_VERIFIED | [src/services/printedDocumentsService.ts](../../src/services/printedDocumentsService.ts) / [supabase/migrations/20261126000100_document_printing.sql](../../supabase/migrations/20261126000100_document_printing.sql) / [docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md](../../docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md) |
| DOC-02 | Configurable workflow approval and document lifecycle | PARTIALLY_IMPLEMENTED | [src/app/App.tsx](../../src/app/App.tsx) admin/automation and admin/studio routes / [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) |
| SEC-01 | Single-branch onboarding, sign-in and role isolation | VERIFIED_COMPLETE | [src/components/ProtectedRoute.tsx](../../src/components/ProtectedRoute.tsx) / [src/lib/authSession.ts](../../src/lib/authSession.ts) / [database/tests/role-security.mjs](../../database/tests/role-security.mjs) / [docs/IMPLEMENTATION_STATUS.md](../../docs/IMPLEMENTATION_STATUS.md) |
| SEC-02 | Hosted parity, credential governance, DR and privacy sign-off | PARTIALLY_IMPLEMENTED | [database/inspection/schema-audit.sql](../../database/inspection/schema-audit.sql) / [docs/DEPLOYMENT.md](../../docs/DEPLOYMENT.md) / [docs/SECURITY_CHECKLIST.md](../../docs/SECURITY_CHECKLIST.md) / [docs/PERFORMANCE_ADVISOR_REVIEW.md](../../docs/PERFORMANCE_ADVISOR_REVIEW.md) |
| SEC-03 | Release QA, observability and service ownership | PARTIALLY_IMPLEMENTED | [.github/workflows/validate.yml](../../.github/workflows/validate.yml) / [package.json](../../package.json) / [vercel.json](../../vercel.json) / [docs/DEPLOYMENT.md](../../docs/DEPLOYMENT.md) |

## Verified workflow boundaries

| Slice | Trace and evidence |
|---|---|
| Checkout and shift | CashierPOSPage → salesService.completePOSSale → complete_pos_sale → sale, invoice, payment, movement, journal and audit. Server checks company, cashier, branch, warehouse and open shift. Prior hosted synthetic acceptance records zero cash difference. Local checks covered balance and idempotency. |
| Standalone invoice and instalments | InvoicingPage → invoiceDraftService and businessReceivablesService → draft, issue and payment RPCs. Server calculates totals and records invoice, receipt, journal and audit. Prior hosted test used SAR 115 with receipts of 40 and 75. The government clearance gate is separate. |
| Stock receipt | Inventory UI → businessInventoryService → receive_stock → quantity, movement, clearing journal and audit. Test evidence includes retry and synthetic subsequent checkout. |
| Tenant and role checks | ProtectedRoute and AuthContext → readAccessSnapshot → user/permission reads → RLS and RPCs. Prior role-change acceptance tested denial of manager writes using an existing session. Current audit reran security test suites and read hosted metadata only. |
| AI and tax authority | Separate Edge boundaries, local/mock evidence and historical provider evidence. Current availability and authority success must be verified for the release scope. |

Historical hosted synthetic run: .tmp/release-acceptance/20261123T140809Z-d5b63a035835/report.json. See [implementation status](../IMPLEMENTATION_STATUS.md), [field acceptance](../FIRST_BRANCH_FIELD_ACCEPTANCE.md), [ZATCA evidence](../ZATCA_PHASE2_LOCAL.md) and [AI architecture](../AI_ARCHITECTURE.md).

## Tests executed in Phase 0

| Command | Environment | Observed result |
|---|---|---|
| `pnpm.cmd run typecheck` | Windows checkout and installed dependencies | Exit 0. |
| `pnpm.cmd run build` | Local Vite production build | Exit 0. Transformed 2,992 modules. No upload. |
| `pnpm.cmd run test` | Local Vitest | 353 passed in 35 files. |
| `node.exe database/tests/transactions.mjs` | Isolated PGlite and synthetic fixtures | 25 passed. Pilot journey, scope and idempotency. |
| `node.exe database/tests/role-security.mjs` | Isolated PGlite | 16 passed. Role downgrade and foreign permission lookup. |
| `node.exe database/tests/security-parity.mjs` | Isolated PGlite | 23 passed. Cross-company references and posting invariants. |
| `node.exe database/tests/business-workflows.mjs` | Isolated PGlite | 9 passed. Business records, authorization and receipt replay. |
| `node.exe database/tests/internal-table-grants.mjs` | Isolated PostgreSQL with `AI_LOCAL_PREVIEW=true` | Exit 0. Internal grants, KV, stale/invalid role rejection and quota caps. |
| `node.exe database/tests/assistant-receipt-race.mjs` | Isolated PostgreSQL 18.4 with two sessions | Exit 0. One SAR 75 receipt and one journal, zero final due. A normal SAR 10 receipt forced a new confirmation for SAR 65. |
| `node.exe database/tests/zatca-standard-issuance.mjs` | Isolated PostgreSQL and `ZATCA_LOCAL_PREVIEW=true` | Exit 0. Three documents and three journals, counters 1–3, PIH linked, immutable snapshot, missing-field rollback, replay and company denial. |
| `node.exe database/tests/zatca-simulation-clearance.mjs` | Isolated PostgreSQL with mocked authority | Exit 0. Accepted XML byte match. Rejected and unknown outcomes stayed unavailable for official download, with no duplicate invoice, journal or ICV. |
| `node.exe database/build-migrations.mjs --check` | Local repository | Exit 0. Checked the two generated migrations in the canonical generation plan. |
| Catalog and Advisor read | Connected Supabase project, metadata-only | Completed. See [database](DATABASE_ARCHITECTURE_REVIEW.md) and [security](SECURITY_AND_COMPLIANCE_REVIEW.md) reviews for exact counts. |

The first internal-table attempt omitted the local preview flag and stopped before database provisioning. The isolated rerun passed. Phase 0 did not repeat the full browser acceptance, official SDK, local Deno Edge suites, external integrations, or physical tests. Use prior scoped evidence only where cited. These commands do not add up to a single end-to-end acceptance run on one deployed version.
