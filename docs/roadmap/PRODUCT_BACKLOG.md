# ERPX-AI product backlog

Phase 0, 2026-12-04. Effort is estimated engineering and QA person-days, inclusive of regression and review. Dependencies refer to feature IDs or external prerequisites. Verified slices retain revalidation tasks. P0 is a commercial gate, P1 a competitive enhancement, P2 advanced expansion.

- **P0** 19 items, 141-242 person-days.
- **P1** 13 items, 157-266 person-days.
- **P2** 4 items, 75-122 person-days.

## Sprint 2B local delivery, 2026-12-07

This is an engineering acceptance update to the historical Phase 0 classification below. Approved commercial workflow coverage remains **6/36 (16.7%)**. The seven financial tickets are subdeliverables of the existing product workflows; they do not create seven additional commercially approved workflows. Commercial Release V1.0 remains **ON HOLD**, and Sprint 3 has not started.

| Ticket | Implemented local scope | Verified evidence and remaining decision |
|---|---|---|
| FIN-005 | Native multi-invoice bank receipts, advances, statements and configurable historical aging | Actual GoTrue/RPC and browser partial/full receipts, replay and zero AR control. Unsupported historical corrections fail closed. Accountant policy review remains required. |
| FIN-006 | Supplier bills, independent review, stock/VAT/AP posting and allocated payments | Actual API and UI 2,300 bill/1,000 payment; AP control 1,300. Unsupported nonrecoverable VAT posting is rejected. |
| FIN-007 | Reviewed CSV GL opening, explicit AR/AP/stock schedules, native stock opening and subledger settlements | Actual API/UI 10,000 capital opening; detailed schedule/settlement and competing-allocation tests on PGlite and native PostgreSQL. Opening balances require real accountant acceptance. |
| FIN-008 | Bank register, CSV statement import, split matching, fees, unmatch and independent approval | Actual API/UI statement and fee workflow; bank 10,125, zero difference, duplicate source protections. No bank-provider integration is claimed. |
| FIN-009 | AR/AP/bank/inventory controls with the same reporting cutoff | All four differences zero in independent SQL, actual RPCs, UI and the restored application. Standard-cost and historical-evidence boundaries remain explicit. |
| FIN-010 | Shared posting locks, authorized audited reopening and finalized-year protection | Native isolation/concurrency suites and actual close locking passed. The fiscal calendar and responsibilities still need accountant approval. |
| FIN-011 | Preview, independent close review, once-only retained-earnings posting and atomic year lock | Actual GoTrue close moved profit 975, preserved the original seven source journals, created one close journal and retained zero control differences. No real accountant sign-off is inferred. |

The actual seven-operation cycle was executed both through authenticated APIs and through the application UI in a separate synthetic company. The UI acceptance retained 19 persisted actions and 28 English/Arabic desktop/mobile route cases. Mocked historical browser checks remain separate evidence. See [integrated financial acceptance](../qa/INTEGRATED_FINANCIAL_ACCEPTANCE.md), [Sprint 2B execution report](../qa/PHASE_1C_SPRINT_2B_TEST_REPORT.md), [recovery plan](../infrastructure/DISASTER_RECOVERY_PLAN.md) and [accountant checklist](../qa/ACCOUNTANT_ACCEPTANCE_CHECKLIST.md).

The original dirty working tree and approved `phase1/commercial-foundation` artifact are preserved. The integrated development branch is the review candidate. Hosted migration application, production deployment and commercial status promotion have not been performed.

## FIN-01 Issue standalone invoice and collect two instalments

| Field | Requirement |
|---|---|
| Module | Finance and Accounting |
| Current status | VERIFIED_COMPLETE |
| Priority | P0 |
| Evidence | [src/app/pages/InvoicingPage.tsx](../../src/app/pages/InvoicingPage.tsx) / [src/services/invoiceDraftService.ts](../../src/services/invoiceDraftService.ts) / [supabase/migrations/20261022000300_business_records.sql](../../supabase/migrations/20261022000300_business_records.sql) / [docs/IMPLEMENTATION_STATUS.md](../../docs/IMPLEMENTATION_STATUS.md) / [database/tests/transactions.mjs](../../database/tests/transactions.mjs) |
| Required database changes | None for validated SAR path |
| Required frontend changes | None for validated path |
| Dependencies | SEC-01 |
| Security requirements | Finance permissions and same-company receipt; stable request ID |
| Accounting impact | Post balanced AR, VAT, revenue and cash entries |
| Acceptance criteria | Repeat the hosted synthetic 115 SAR case with 40 and 75 SAR and balance zero |
| Required automated tests | Browser issue/pay, transaction replay, overpayment and foreign-company deny |
| Effort | 2-4 person-days |

## FIN-02 Opening balances, journal close and reversals

| Field | Requirement |
|---|---|
| Module | Finance and Accounting |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P0 |
| Evidence | [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) / [docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md](../../docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md) / [database/tests/business-workflows.mjs](../../database/tests/business-workflows.mjs) |
| Required database changes | Review posting constraints, period locks, reversal references and opening import; retain legacy balances |
| Required frontend changes | Accountant import, reconciliation and close screens |
| Dependencies | FIN-01; INV-01 |
| Security requirements | Maker/checker, immutable posted entries and close audit |
| Accounting impact | Opening TB, stock GL, bank and subledgers reconcile |
| Acceptance criteria | Sign opening balances and prove post-close attempts fail, reversal hits open period |
| Required automated tests | Balanced posting, closure regression, reversal, reconciliation |
| Effort | 16-24 person-days |

## FIN-03 Supplier liabilities, bank reconciliation and VAT reporting

| Field | Requirement |
|---|---|
| Module | Finance and Accounting |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P0 |
| Evidence | [src/app/pages/finance](../../src/app/pages/finance) / [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) / [supabase/migrations/20261022000300_business_records.sql](../../supabase/migrations/20261022000300_business_records.sql) |
| Required database changes | Validate posting rules, settlement links and effective dates |
| Required frontend changes | Exceptions, reconciliation and export drilldown |
| Dependencies | FIN-02 / BUY-01 |
| Security requirements | Treasury vs posting permissions and audit |
| Accounting impact | AP, bank and VAT control totals |
| Acceptance criteria | Match statements and VAT sample to GL and trace each discrepancy |
| Required automated tests | Golden trial balance and settlement reconciliation |
| Effort | 12-20 person-days |

## ZAT-01 Standard invoice preparation and external clearance

| Field | Requirement |
|---|---|
| Module | Saudi ZATCA Compliance |
| Current status | BLOCKED |
| Priority | P0 |
| Evidence | [docs/ZATCA_PHASE2_LOCAL.md](../../docs/ZATCA_PHASE2_LOCAL.md) / [supabase/functions/zatca/index.ts](../../supabase/functions/zatca/index.ts) / [supabase/functions/_shared/zatcaStandardXml.ts](../../supabase/functions/_shared/zatcaStandardXml.ts) / [database/tests/zatca-simulation-clearance.mjs](../../database/tests/zatca-simulation-clearance.mjs) |
| Required database changes | Persist immutable XML/hash chain and submission outcome in validated rollout |
| Required frontend changes | Company setup, clear/retry/reconcile and official XML state |
| Dependencies | FIN-01; onboarding credentials and simulation access |
| Security requirements | EGS keys server-only, rotated and company-bound |
| Accounting impact | Clearance status separate from journal state |
| Acceptance criteria | SDK fixtures plus successful authority simulation and retry of unknown outcomes |
| Required automated tests | SDK hash and PIH, simulation contracts, rejection and double-send tests |
| Effort | 12-20 person-days |

## ZAT-02 Simplified POS reporting, signing and certificate lifecycle

| Field | Requirement |
|---|---|
| Module | Saudi ZATCA Compliance |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P0 |
| Evidence | [supabase/functions/zatca/index.ts](../../supabase/functions/zatca/index.ts) / [src/domain/zatca](../../src/domain/zatca) / [supabase/migrations/20261022000500_zatca_submissions.sql](../../supabase/migrations/20261022000500_zatca_submissions.sql) |
| Required database changes | Persist signed XML and reporting queue, EGS sequencing, durable retry |
| Required frontend changes | Operational status and actionable submission failures |
| Dependencies | POS-01; ZAT-01 |
| Security requirements | Device key isolation, rotation and certificate revocation |
| Accounting impact | Match signed tax documents to POS journal without reposting |
| Acceptance criteria | Signed simplified sale passes SDK and applicable authority simulation/reconciliation |
| Required automated tests | Signer, queue replay, rotation and report deadline tests |
| Effort | 16-28 person-days |

## ZAT-03 Credit/debit notes and regulated retention/export

| Field | Requirement |
|---|---|
| Module | Saudi ZATCA Compliance |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P0 |
| Evidence | [src/domain/invoicing](../../src/domain/invoicing) / [src/domain/zatca](../../src/domain/zatca) / [docs/ZATCA_PHASE2_LOCAL.md](../../docs/ZATCA_PHASE2_LOCAL.md) |
| Required database changes | Reference immutable originals and record linked signed artifacts |
| Required frontend changes | Notes, official export and status visibility |
| Dependencies | POS-02; ZAT-01; ZAT-02 |
| Security requirements | Archive integrity, tenant retrieval controls |
| Accounting impact | Reverse correct VAT and receivable amounts without duplicate journal |
| Acceptance criteria | Approved notes link originals and reconcile accounting and authority statuses |
| Required automated tests | Golden XML, duplicate reversal, archive retrieval and tenant tests |
| Effort | 8-14 person-days |

## Phase 1A/B P0 implementation record

| ID | Previous → current | Changed files and migrations | Tests | Remaining dependencies, acceptance and release impact |
|---|---|---|---|---|
| SEC-02 | PARTIALLY_IMPLEMENTED → PARTIALLY_IMPLEMENTED | Three `20261204` migrations and `database/tests/phase1-release-boundaries.mjs`. See [hosted parity](../infrastructure/MIGRATION_PARITY_REPORT.md), [RPC review](../security/RPC_SECURITY_REMEDIATION.md) and [recovery](../infrastructure/DISASTER_RECOVERY_PLAN.md). | 45/45 local RLS, two-company isolation on both targeted tables, preserved legacy RPC ACL/error, balanced synthetic restore and replay. | Reconcile hosted-only objects, prove two-company authorization against the isolated hosted-equivalent schema, approve Auth/plan and exercise DB plus Storage recovery to agreed RPO/RTO. Blocks commercial release. |
| SEC-03 | PARTIALLY_IMPLEMENTED → PARTIALLY_IMPLEMENTED | CI workflow, app and DB lockfiles, release environment validation and post-release verification scripts, browser fixture and registration validation. No migration for this item. See [release baseline](../releases/RELEASE_BASELINE.md) and [QA](../qa/PHASE_1AB_TEST_REPORT.md). | Frozen install, TypeScript, 354 application tests, 2 environment tests, production build and scan, Chromium acceptance. | Review candidate in GitHub CI, stage the exact artifact and backend versions, route alerts and rehearse rollback. Blocks commercial release. |

FIN-01, SAL-01, INV-01, POS-01 and SEC-01 were rerun as regressions within their established scopes. DOC-01 received browser printing evidence. No workflow status was promoted.

Phase 1B.1 added catalog classification, refreshed Auth configuration evidence and repeated candidate checks. SEC-02 and SEC-03 stay `PARTIALLY_IMPLEMENTED`. Complete review and restore of the hosted-equivalent baseline before promoting either item. [Acceptance evidence](../qa/PHASE_1B1_ACCEPTANCE_REPORT.md) · [Phase 1C ticket proposals](PHASE_1C_FINANCIAL_BACKLOG.md)

Sprint 1 implemented additional local controls for FIN-001, FIN-002, FIN-003, FIN-004 and FIN-020. The existing classifications and verified workflow count are unchanged pending hosted-equivalent integration and accountant acceptance. [Accounting architecture](../finance/ACCOUNTING_ARCHITECTURE.md) · [Sprint 1 QA](../qa/PHASE_1C_SPRINT_1_TEST_REPORT.md)

The historical Sprint 2 checkpoint advanced FIN-005, FIN-007, FIN-009, FIN-010 and FIN-011 while FIN-006 and FIN-008 were still open. The Sprint 2B delivery record above supersedes that implementation checkpoint. Commercial classifications remain subject to the release gates. [Historical Sprint 2 QA](../qa/PHASE_1C_SPRINT_2_TEST_REPORT.md)

## SAL-01 Draft, issue and list a standard sales invoice

| Field | Requirement |
|---|---|
| Module | Sales Management |
| Current status | VERIFIED_COMPLETE |
| Priority | P0 |
| Evidence | [src/app/pages/InvoicingPage.tsx](../../src/app/pages/InvoicingPage.tsx) / [src/services/invoiceDraftService.ts](../../src/services/invoiceDraftService.ts) / [database/tests/transactions.mjs](../../database/tests/transactions.mjs) / [docs/IMPLEMENTATION_STATUS.md](../../docs/IMPLEMENTATION_STATUS.md) |
| Required database changes | None for historical pilot scope |
| Required frontend changes | None for historical pilot scope |
| Dependencies | FIN-01 |
| Security requirements | Server derives company and validates catalog references |
| Accounting impact | Persist the server-calculated taxable total, VAT and issued journal |
| Acceptance criteria | Re-run pilot fixture with exact same totals and records |
| Required automated tests | Invoice evidence and foreign line/replay tests |
| Effort | 1-3 person-days |

## SAL-02 Quote to order, delivery, then invoice

| Field | Requirement |
|---|---|
| Module | Sales Management |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P1 |
| Evidence | [src/app/pages/SalesPage.tsx](../../src/app/pages/SalesPage.tsx) / [supabase/migrations/20261022000100_core.sql](../../supabase/migrations/20261022000100_core.sql) / [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) |
| Required database changes | Define quoted prices, fulfilment and conversion links |
| Required frontend changes | Quote/order lifecycle and delivery status |
| Dependencies | INV-02; FIN-02 |
| Security requirements | Approvals and price override logging |
| Accounting impact | Revenue begins only at approved event |
| Acceptance criteria | Partial delivery and invoice traced without duplicate revenue |
| Required automated tests | Lifecycle, concurrent conversion and price override tests |
| Effort | 10-17 person-days |

## SAL-03 Price policies, discounts and returns reconciliation

| Field | Requirement |
|---|---|
| Module | Sales Management |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P1 |
| Evidence | [src/domain/invoicing](../../src/domain/invoicing) / [src/services/salesService.ts](../../src/services/salesService.ts) / [docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md](../../docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md) |
| Required database changes | Preserve approved price/tax snapshot and return references |
| Required frontend changes | Authorized discount and return reason review |
| Dependencies | POS-02; FIN-02 |
| Security requirements | Discount limits and approval audit |
| Accounting impact | Correct taxable base, cash and stock effects |
| Acceptance criteria | Invoice and refund reflect the server price baseline |
| Required automated tests | Price boundary, fractional VAT and reversal tests |
| Effort | 6-11 person-days |

## INV-01 Receive stock and deduct one warehouse on sale

| Field | Requirement |
|---|---|
| Module | Inventory Management |
| Current status | VERIFIED_COMPLETE |
| Priority | P0 |
| Evidence | [src/services/businessInventoryService.ts](../../src/services/businessInventoryService.ts) / [src/services/inventoryService.ts](../../src/services/inventoryService.ts) / [database/tests/transactions.mjs](../../database/tests/transactions.mjs) / [docs/IMPLEMENTATION_STATUS.md](../../docs/IMPLEMENTATION_STATUS.md) |
| Required database changes | None for supported synthetic one-branch path |
| Required frontend changes | None for pilot path |
| Dependencies | SEC-01 |
| Security requirements | Branch warehouse ownership and stock locks |
| Accounting impact | Receipt clearing and POS inventory/COGS |
| Acceptance criteria | Opening 10, sell 2, remaining 8 and linked stock/GL |
| Required automated tests | Hosted-rehearsal replay, last-unit concurrency and retry |
| Effort | 2-4 person-days |

## INV-02 Counts, adjustments, transfers and valuation

| Field | Requirement |
|---|---|
| Module | Inventory Management |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P0 |
| Evidence | [src/app/pages/InventoryManagementPage.tsx](../../src/app/pages/InventoryManagementPage.tsx) / [supabase/migrations/20261022000100_core.sql](../../supabase/migrations/20261022000100_core.sql) / [docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md](../../docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md) |
| Required database changes | Atomic movement pairs, approved variance and explicit valuation policy |
| Required frontend changes | Count sessions, approval and quantity/value reconciliation |
| Dependencies | FIN-02; INV-01 |
| Security requirements | Segregate counts and approval; enforce both warehouse scopes |
| Accounting impact | Stock valuation variance, no artificial transfer profit |
| Acceptance criteria | Physical count matches ledger and pending movements |
| Required automated tests | Concurrent count, transfer rollback, valuation and tenant tests |
| Effort | 12-20 person-days |

## INV-03 Lot/serial traceability and replenishment

| Field | Requirement |
|---|---|
| Module | Inventory Management |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P1 |
| Evidence | [supabase/migrations/20261022000100_core.sql](../../supabase/migrations/20261022000100_core.sql) / [src/services/inventoryService.ts](../../src/services/inventoryService.ts) / [supabase/functions/ai/tools.ts](../../supabase/functions/ai/tools.ts) |
| Required database changes | Review historical internal names; add canonical lot/serial movement references |
| Required frontend changes | Lot selection and reorder suggestions |
| Dependencies | INV-02; BUY-02 |
| Security requirements | Tenant-scoped references and auditing |
| Accounting impact | Trace landed cost and inventory value by lot |
| Acceptance criteria | Trace all quantities through returns/transfers |
| Required automated tests | Serial uniqueness, expiry/lot and cross-company tests |
| Effort | 10-18 person-days |

## POS-01 Cash sale, stock lock, receipt and shift close

| Field | Requirement |
|---|---|
| Module | Point of Sale |
| Current status | VERIFIED_COMPLETE |
| Priority | P0 |
| Evidence | [src/app/pages/cashier/CashierPOSPage.tsx](../../src/app/pages/cashier/CashierPOSPage.tsx) / [supabase/migrations/20261022000200_transactional_sales.sql](../../supabase/migrations/20261022000200_transactional_sales.sql) / [docs/IMPLEMENTATION_STATUS.md](../../docs/IMPLEMENTATION_STATUS.md) / [database/tests/transactions.mjs](../../database/tests/transactions.mjs) |
| Required database changes | None for verified technical scope |
| Required frontend changes | None for pilot technical path |
| Dependencies | INV-01; SEC-01 |
| Security requirements | Allow only active own shift and warehouse; stable checkout key |
| Accounting impact | Cash, sales, VAT, cost and inventory post atomically |
| Acceptance criteria | Repeat synthetic sale and close at zero difference |
| Required automated tests | Checkout retry, two simultaneous sales, shift-lock regression |
| Effort | 2-4 person-days |

## POS-02 Mixed tenders, refunds and voids

| Field | Requirement |
|---|---|
| Module | Point of Sale |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P0 |
| Evidence | [src/services/salesService.ts](../../src/services/salesService.ts) / [src/app/pages/cashier/CashierPOSPage.tsx](../../src/app/pages/cashier/CashierPOSPage.tsx) / [docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md](../../docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md) |
| Required database changes | Unified tender and compensating transaction with refund limit and references |
| Required frontend changes | Split payment and supervisor-approved return UI |
| Dependencies | FIN-02 / POS-01 |
| Security requirements | Cashier vs supervisor, replay protection and audited reason |
| Accounting impact | Reverse revenue/VAT, cash or settlement and inventory correctly |
| Acceptance criteria | Multiple tenders and partial refund reconcile once after lost response |
| Required automated tests | Duplicate/out-of-order refund and tender reconciliation |
| Effort | 14-23 person-days |

## POS-03 Field terminal, Arabic receipts and hardware sign-off

| Field | Requirement |
|---|---|
| Module | Point of Sale |
| Current status | BLOCKED |
| Priority | P0 |
| Evidence | [src/app/pages/cashier/receipt.ts](../../src/app/pages/cashier/receipt.ts) / [docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md](../../docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md) |
| Required database changes | None planned for same-session reprint |
| Required frontend changes | Hardware walkthrough and bilingual failure handling |
| Dependencies | POS-01; target printer/scanner and branch sign-off |
| Security requirements | Reprint only from authorized retained receipt |
| Accounting impact | Reprint creates no extra financial rows |
| Acceptance criteria | Scan physical SKU, print and reprint same Arabic receipt and count drawer |
| Required automated tests | Browser print, row-count checks and hardware acceptance checklist |
| Effort | 4-7 person-days |

## BUY-01 Supplier and purchase request approval with stock receipt

| Field | Requirement |
|---|---|
| Module | Procurement and Suppliers |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P0 |
| Evidence | [src/app/pages/PurchasesPage.tsx](../../src/app/pages/PurchasesPage.tsx) / [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) / [database/tests/business-workflows.mjs](../../database/tests/business-workflows.mjs) |
| Required database changes | Confirm relationships between request, order and physical receipt |
| Required frontend changes | Purchasing approval and receiving exceptions |
| Dependencies | INV-01; SEC-01 |
| Security requirements | Approval limits and requester/approver separation |
| Accounting impact | Receipt clearing and later AP linkage |
| Acceptance criteria | Approve own-scope order and receive only accepted quantities |
| Required automated tests | Order-to-receipt UI and over-receipt integration |
| Effort | 7-12 person-days |

## BUY-02 Three-way matching, supplier returns and landed cost

| Field | Requirement |
|---|---|
| Module | Procurement and Suppliers |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P1 |
| Evidence | [supabase/migrations/20261022000100_core.sql](../../supabase/migrations/20261022000100_core.sql) / [src/app/pages/PurchasesPage.tsx](../../src/app/pages/PurchasesPage.tsx) / [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) |
| Required database changes | Order/receipt/bill allocations, invoice duplicate and mismatch constraints |
| Required frontend changes | Match exceptions and vendor credits |
| Dependencies | BUY-01; FIN-03; INV-02 |
| Security requirements | Block approvals above tolerance without reviewer |
| Accounting impact | Clear accrued inventory, AP, VAT and cost differences |
| Acceptance criteria | Bill number replay once, mismatch visible and returns reconcile |
| Required automated tests | Overbilling, quantity variance and refund posting tests |
| Effort | 13-22 person-days |

## CRM-01 Company-scoped customer selection and invoice creation

| Field | Requirement |
|---|---|
| Module | CRM and Customer Loyalty |
| Current status | VERIFIED_COMPLETE |
| Priority | P0 |
| Evidence | [src/services/customersService.ts](../../src/services/customersService.ts) / [src/services/customersService.test.ts](../../src/services/customersService.test.ts) / [src/app/pages/InvoicingPage.tsx](../../src/app/pages/InvoicingPage.tsx) / [docs/IMPLEMENTATION_STATUS.md](../../docs/IMPLEMENTATION_STATUS.md) |
| Required database changes | None for invoicing customer flow |
| Required frontend changes | None for pilot |
| Dependencies | SAL-01 |
| Security requirements | Same-company client lookup and update |
| Accounting impact | Use correct counterparty for AR |
| Acceptance criteria | Select same-company customer from invoice journey |
| Required automated tests | Company filter, duplicate and UI invoice linkage |
| Effort | 1-3 person-days |

## CRM-02 Leads, activities and loyalty points

| Field | Requirement |
|---|---|
| Module | CRM and Customer Loyalty |
| Current status | NOT_IMPLEMENTED |
| Priority | P1 |
| Evidence | [src/app/App.tsx](../../src/app/App.tsx) CRM GenericPage / [src/services/customersService.ts](../../src/services/customersService.ts) |
| Required database changes | Dedicated pipeline and loyalty event ledger if approved |
| Required frontend changes | Lead pipeline and transactional points dashboard |
| Dependencies | CRM-01; POS-02 |
| Security requirements | Consent, retention and role-scoped customer data |
| Accounting impact | Recognize loyalty liability by approved accounting treatment |
| Acceptance criteria | Redeem once and reverse points on return |
| Required automated tests | Points idempotency, role controls and CRM workflow tests |
| Effort | 16-26 person-days |

## HR-01 Employee, attendance and leave workflows

| Field | Requirement |
|---|---|
| Module | Human Resources |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P1 |
| Evidence | [src/app/pages/hr](../../src/app/pages/hr) / [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) / [database/tests/business-workflows.mjs](../../database/tests/business-workflows.mjs) |
| Required database changes | Validate effective-dated employment and leave balances |
| Required frontend changes | Employee manager/self-service approval flows |
| Dependencies | SEC-01 |
| Security requirements | HR/customer tenant separation and sensitive data policy |
| Accounting impact | Attendance influences approved payroll input |
| Acceptance criteria | Approve leave without leaking employee records |
| Required automated tests | Attendance, entitlements, role and payroll handoff tests |
| Effort | 12-20 person-days |

## HR-02 Recruitment, employee records and self-service maturity

| Field | Requirement |
|---|---|
| Module | Human Resources |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P2 |
| Evidence | [src/app/pages/hr/RecruitmentPage.tsx](../../src/app/pages/hr/RecruitmentPage.tsx) / [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) |
| Required database changes | Retention policy and scoped applicant/employee document metadata |
| Required frontend changes | Recruitment transitions and employee document views |
| Dependencies | HR-01; DOC-02 |
| Security requirements | Private access, consent/retention and access review |
| Accounting impact | None until hire/posts exist |
| Acceptance criteria | Clearly separate applicants and employment files |
| Required automated tests | Role access, removal/retention and job states |
| Effort | 8-14 person-days |

## PAY-01 Payroll draft/approval, liabilities and payment matching

| Field | Requirement |
|---|---|
| Module | Payroll |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P1 |
| Evidence | [src/app/pages/hr/PayrollPage.tsx](../../src/app/pages/hr/PayrollPage.tsx) / [supabase/migrations/20261022000300_business_records.sql](../../supabase/migrations/20261022000300_business_records.sql) / [database/tests/business-workflows.mjs](../../database/tests/business-workflows.mjs) |
| Required database changes | Effective rules, locked payroll run and employee/detail ledger links |
| Required frontend changes | Exception review and controlled pay-run approval |
| Dependencies | HR-01; FIN-02 |
| Security requirements | Payroll maker/checker and employee data masking |
| Accounting impact | Approved payroll posts payables, deductions and clearing |
| Acceptance criteria | Approved accountant golden run ties to journals and payslips |
| Required automated tests | Reversal, duplicate runs, approval, precision and isolation tests |
| Effort | 16-26 person-days |

## PAY-02 Saudi payroll regime files and statutory calculations

| Field | Requirement |
|---|---|
| Module | Payroll |
| Current status | BLOCKED |
| Priority | P1 |
| Evidence | [src/app/pages/hr/PayrollPage.tsx](../../src/app/pages/hr/PayrollPage.tsx) / [docs/enterprise/08-ERP-MODULES-ANALYSIS.md](../../docs/enterprise/08-ERP-MODULES-ANALYSIS.md) |
| Required database changes | Versioned statutory inputs and export history after specialist validation |
| Required frontend changes | Review export and rejection workflow |
| Dependencies | PAY-01; licensed specialist and operator credentials |
| Security requirements | Encrypted employee/bank references and export auditing |
| Accounting impact | Reconcile employer liabilities and net payments |
| Acceptance criteria | Validate sanctioned files with employer acceptance evidence |
| Required automated tests | Golden jurisdiction scenarios, export validation and privacy tests |
| Effort | 12-20 person-days |

## BI-01 Operational dashboard and reproducible export

| Field | Requirement |
|---|---|
| Module | Business Intelligence and Reporting |
| Current status | IMPLEMENTED_NOT_VERIFIED |
| Priority | P0 |
| Evidence | [src/app/pages/DashboardPage.tsx](../../src/app/pages/DashboardPage.tsx) / [src/services/invoicesService.ts](../../src/services/invoicesService.ts) / [docs/PERFORMANCE_ADVISOR_REVIEW.md](../../docs/PERFORMANCE_ADVISOR_REVIEW.md) |
| Required database changes | Review pending index and projected read model separately |
| Required frontend changes | Snapshot report period and preserve CSV boundaries |
| Dependencies | FIN-02; SAL-01 |
| Security requirements | Tenant-safe reporting and export policies |
| Accounting impact | Published totals reconcile to source documents by period/currency |
| Acceptance criteria | Current release exports full CSV matching independent ledger/source aggregate |
| Required automated tests | Pagination ties, export parity and company filters |
| Effort | 5-9 person-days |

## BI-02 Management, regulatory and dimensioned financial reporting

| Field | Requirement |
|---|---|
| Module | Business Intelligence and Reporting |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P1 |
| Evidence | [src/app/pages/finance](../../src/app/pages/finance) / [src/app/pages/ExecutiveDashboard.tsx](../../src/app/pages/ExecutiveDashboard.tsx) / [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) |
| Required database changes | Materialize reviewed financial views and dimensions with traceability |
| Required frontend changes | Filter, drilldown and export lineage |
| Dependencies | FIN-03 |
| Security requirements | Role and branch boundaries also on exports |
| Accounting impact | P&L, VAT and balance sheet trace to posted journal |
| Acceptance criteria | Approved tie-out against accountant reference |
| Required automated tests | Golden reports, as-of boundary and no unposted rows |
| Effort | 10-18 person-days |

## AI-01 Scoped assistant readings with production provider and fallback policy

| Field | Requirement |
|---|---|
| Module | AI Intelligence and Automation |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P1 |
| Evidence | [supabase/functions/ai/handler.ts](../../supabase/functions/ai/handler.ts) / [supabase/functions/ai/tools.ts](../../supabase/functions/ai/tools.ts) / [src/app/components/AIAssistant.tsx](../../src/app/components/AIAssistant.tsx) / [docs/AI_ARCHITECTURE.md](../../docs/AI_ARCHITECTURE.md) |
| Required database changes | Existing RLS and quota only; verify hosted function parity |
| Required frontend changes | Role-scoped source display and provider failure status |
| Dependencies | SEC-01; reviewed provider reliability and privacy |
| Security requirements | User JWT for reads, whitelisted tools, no unrestricted SQL |
| Accounting impact | Read-only output, reconcile amounts to sources |
| Acceptance criteria | Allowed tools succeed with real approved provider and clear errors within quota |
| Required automated tests | Tool schemas, provider timeout, redaction, role/company regression |
| Effort | 8-14 person-days |

## AI-02 Assistant invoice receipt and purchase draft confirmations

| Field | Requirement |
|---|---|
| Module | AI Intelligence and Automation |
| Current status | IMPLEMENTED_NOT_VERIFIED |
| Priority | P1 |
| Evidence | [supabase/functions/ai/tools.ts](../../supabase/functions/ai/tools.ts) / [database/tests/assistant-receipt-race.mjs](../../database/tests/assistant-receipt-race.mjs) / [supabase/functions/ai/README.md](../../supabase/functions/ai/README.md) |
| Required database changes | Review local receipt/purchase persistence before production enablement |
| Required frontend changes | Show exact context and amounts at review, cancel/confirm/retry distinctly |
| Dependencies | FIN-01; BUY-01; AI-01 |
| Security requirements | Explicit confirmation, same actor/company/branch, recheck permission |
| Accounting impact | One receipt and one journal; purchase draft has no posting |
| Acceptance criteria | Local and staging traces show no confirmation replay or stale-balance double collection |
| Required automated tests | Two sessions, lost reply, revoked rights and cross-tenant tests |
| Effort | 8-14 person-days |

## AI-03 Forecasting, engineering automation and evaluation

| Field | Requirement |
|---|---|
| Module | AI Intelligence and Automation |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P2 |
| Evidence | [src/app/pages/AIWorkspacePage.tsx](../../src/app/pages/AIWorkspacePage.tsx) / [docs/AI_ARCHITECTURE.md](../../docs/AI_ARCHITECTURE.md) |
| Required database changes | Versioned sources, evaluation and policy gates if approved |
| Required frontend changes | Evidence-backed forecasts and human review |
| Dependencies | BI-02; AI-01 |
| Security requirements | No cross-tenant training by default; scoped tool permissions |
| Accounting impact | No autonomous posting |
| Acceptance criteria | Published model quality evaluation and action approvals |
| Required automated tests | Hallucination, bias, tenant leakage and fault injection tests |
| Effort | 15-25 person-days |

## MFG-01 BOM, MRP and production work orders

| Field | Requirement |
|---|---|
| Module | Manufacturing |
| Current status | NOT_IMPLEMENTED |
| Priority | P2 |
| Evidence | [src/app/App.tsx](../../src/app/App.tsx) MRP and PLM GenericPage routes |
| Required database changes | New BOM versions, work orders, allocations and completions |
| Required frontend changes | Planning and production execution |
| Dependencies | INV-02; FIN-02 |
| Security requirements | Tenant-scoped factories, approval for materials |
| Accounting impact | WIP and finished goods allocations |
| Acceptance criteria | Complete one work order and balance actual consumption |
| Required automated tests | Yield, scrap, concurrency and WIP reconciliation tests |
| Effort | 28-45 person-days |

## PRJ-01 Projects, timesheets, job costing and billing

| Field | Requirement |
|---|---|
| Module | Project Management |
| Current status | NOT_IMPLEMENTED |
| Priority | P2 |
| Evidence | [src/app/App.tsx](../../src/app/App.tsx) projects, timesheets and field-service GenericPage routes |
| Required database changes | Project/assignment/time model and cost/billing references |
| Required frontend changes | Task and time approvals, project cost views |
| Dependencies | FIN-02; SAL-02 |
| Security requirements | Project member permissions, audited billed hours |
| Accounting impact | Labor/WIP and customer billing by project |
| Acceptance criteria | Approved timesheet billed once with costing trail |
| Required automated tests | Rights, overlap, duplicate billing and job margin tests |
| Effort | 24-38 person-days |

## ECM-01 Saudi store connector and event synchronization

| Field | Requirement |
|---|---|
| Module | E-Commerce Integrations |
| Current status | NOT_IMPLEMENTED |
| Priority | P1 |
| Evidence | [src/app/App.tsx](../../src/app/App.tsx) admin/webhooks and food-delivery routes / [supabase/functions/server/index.tsx](../../supabase/functions/server/index.tsx) |
| Required database changes | External ID mapping, tenant-bound outbox/inbox and retries |
| Required frontend changes | Connect stores, alert on conflicts and monitor sync |
| Dependencies | INV-02; SAL-02; POS-02 |
| Security requirements | Signed webhooks, rotated credentials and store-owned scopes |
| Accounting impact | Reconcile tax, payments and channel settlement |
| Acceptance criteria | Replayed event creates one order and one inventory effect |
| Required automated tests | Contract tests with sandbox provider, forgery and retry |
| Effort | 20-32 person-days |

## DOC-01 Printed document templates, QR and controlled sharing

| Field | Requirement |
|---|---|
| Module | Workflow and Document Management |
| Current status | IMPLEMENTED_NOT_VERIFIED |
| Priority | P0 |
| Evidence | [src/services/printedDocumentsService.ts](../../src/services/printedDocumentsService.ts) / [supabase/migrations/20261126000100_document_printing.sql](../../supabase/migrations/20261126000100_document_printing.sql) / [docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md](../../docs/FIRST_BRANCH_FIELD_ACCEPTANCE.md) |
| Required database changes | Validate retention and audited access for frozen print snapshots |
| Required frontend changes | Arabic print, historical search and role-safe QR open |
| Dependencies | POS-03; SEC-01 |
| Security requirements | QR must not bypass company membership |
| Accounting impact | Print/reprint creates no posting |
| Acceptance criteria | Authorized user opens correct QR and unauthorized user denied |
| Required automated tests | PDF print, QR, logged access and no-write tests |
| Effort | 4-8 person-days |

## DOC-02 Configurable workflow approval and document lifecycle

| Field | Requirement |
|---|---|
| Module | Workflow and Document Management |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P1 |
| Evidence | [src/app/App.tsx](../../src/app/App.tsx) admin/automation and admin/studio routes / [src/services/businessRecordsService.ts](../../src/services/businessRecordsService.ts) |
| Required database changes | Versioned state transitions, actor decisions and immutable audit |
| Required frontend changes | Approval queues, versioning and retention UI |
| Dependencies | SEC-02; BUY-01 |
| Security requirements | Prevent self-approval and cross-company links |
| Accounting impact | Approval never silently posts source ledger |
| Acceptance criteria | Configure a validated approval route and trace every transition |
| Required automated tests | State machine, bypass, retention and approval tests |
| Effort | 16-28 person-days |

## SEC-01 Single-branch onboarding, sign-in and role isolation

| Field | Requirement |
|---|---|
| Module | Platform Administration and Security |
| Current status | VERIFIED_COMPLETE |
| Priority | P0 |
| Evidence | [src/components/ProtectedRoute.tsx](../../src/components/ProtectedRoute.tsx) / [src/lib/authSession.ts](../../src/lib/authSession.ts) / [database/tests/role-security.mjs](../../database/tests/role-security.mjs) / [docs/IMPLEMENTATION_STATUS.md](../../docs/IMPLEMENTATION_STATUS.md) |
| Required database changes | None for verified narrow path |
| Required frontend changes | None for pilot baseline |
| Dependencies | Existing hosted pilot accounts and branch scope |
| Security requirements | Server authorization and active company/role identity |
| Accounting impact | Access only; segregation supports financial posting |
| Acceptance criteria | Hosted synthetic acceptance and role downgrade recheck on release |
| Required automated tests | JWT refresh and open-session downgrade; role and tenant deny |
| Effort | 3-5 person-days |

## SEC-02 Hosted parity, credential governance, DR and privacy sign-off

| Field | Requirement |
|---|---|
| Module | Platform Administration and Security |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P0 |
| Evidence | [database/inspection/schema-audit.sql](../../database/inspection/schema-audit.sql) / [docs/DEPLOYMENT.md](../../docs/DEPLOYMENT.md) / [docs/SECURITY_CHECKLIST.md](../../docs/SECURITY_CHECKLIST.md) / [docs/PERFORMANCE_ADVISOR_REVIEW.md](../../docs/PERFORMANCE_ADVISOR_REVIEW.md) |
| Required database changes | Reconcile applied versions, function grants and backups; no speculative migration |
| Required frontend changes | Evidence views or runbooks for admin and restore operators |
| Dependencies | SEC-01; FIN-02 |
| Security requirements | MFA/password controls, secret rotation, private audit and restore access |
| Accounting impact | Recover all journals and reconcile balance after restore |
| Acceptance criteria | Independent smoke and restore drill meet agreed RPO/RTO and zero tenant leak |
| Required automated tests | Clean CI, negative role tests, restore exercise and supply-chain scan |
| Effort | 12-20 person-days |

## SEC-03 Release QA, observability and service ownership

| Field | Requirement |
|---|---|
| Module | Platform Administration and Security |
| Current status | PARTIALLY_IMPLEMENTED |
| Priority | P0 |
| Evidence | [.github/workflows/validate.yml](../../.github/workflows/validate.yml) / [package.json](../../package.json) / [vercel.json](../../vercel.json) / [docs/DEPLOYMENT.md](../../docs/DEPLOYMENT.md) |
| Required database changes | Schema drift manifest and rollback evidence |
| Required frontend changes | Readiness dashboards and actionable error IDs |
| Dependencies | SEC-02; FIN-02 |
| Security requirements | Redacted logs and isolated environments |
| Accounting impact | Monitor ledger integrity and reconciliation errors |
| Acceptance criteria | Pinned clean build, approved staging release and alert routing work |
| Required automated tests | Clean-install CI, dashboard probes, recovery and synthetic release tests |
| Effort | 8-14 person-days |
