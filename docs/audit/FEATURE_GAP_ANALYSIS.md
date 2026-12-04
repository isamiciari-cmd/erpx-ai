# ERPX-AI feature gaps

Release gates depend on the approved branch workflow and regulated scope. Confirm applicable ZATCA and tender/return requirements before onboarding. See the [backlog](../roadmap/PRODUCT_BACKLOG.md) for acceptance and test owners by capability.

| ID | Priority | Status | Capability and gap | Required evidence |
|---|---|---|---|---|
| FIN-01 | P0 | VERIFIED_COMPLETE | Issue standalone invoice and collect two instalments. None for validated path | Repeat the hosted synthetic 115 SAR case with 40 and 75 SAR and balance zero |
| FIN-02 | P0 | PARTIALLY_IMPLEMENTED | Opening balances, journal close and reversals. Accountant import, reconciliation and close screens | Sign opening balances and prove post-close attempts fail, reversal hits open period |
| FIN-03 | P0 | PARTIALLY_IMPLEMENTED | Supplier liabilities, bank reconciliation and VAT reporting. Exceptions, reconciliation and export drilldown | Match statements and VAT sample to GL and trace each discrepancy |
| ZAT-01 | P0 | BLOCKED | Standard invoice preparation and external clearance. Company setup, clear/retry/reconcile and official XML state | SDK fixtures plus successful authority simulation and retry of unknown outcomes |
| ZAT-02 | P0 | PARTIALLY_IMPLEMENTED | Simplified POS reporting, signing and certificate lifecycle. Operational status and actionable submission failures | Signed simplified sale passes SDK and applicable authority simulation/reconciliation |
| ZAT-03 | P0 | PARTIALLY_IMPLEMENTED | Credit/debit notes and regulated retention/export. Notes, official export and status visibility | Approved notes link originals and reconcile accounting and authority statuses |
| SAL-01 | P0 | VERIFIED_COMPLETE | Draft, issue and list a standard sales invoice. None for historical pilot scope | Re-run pilot fixture with exact same totals and records |
| INV-01 | P0 | VERIFIED_COMPLETE | Receive stock and deduct one warehouse on sale. None for pilot path | Opening 10, sell 2, remaining 8 and linked stock/GL |
| INV-02 | P0 | PARTIALLY_IMPLEMENTED | Counts, adjustments, transfers and valuation. Count sessions, approval and quantity/value reconciliation | Physical count matches ledger and pending movements |
| POS-01 | P0 | VERIFIED_COMPLETE | Cash sale, stock lock, receipt and shift close. None for pilot technical path | Repeat synthetic sale and close at zero difference |
| POS-02 | P0 | PARTIALLY_IMPLEMENTED | Mixed tenders, refunds and voids. Split payment and supervisor-approved return UI | Multiple tenders and partial refund reconcile once after lost response |
| POS-03 | P0 | BLOCKED | Field terminal, Arabic receipts and hardware sign-off. Hardware walkthrough and bilingual failure handling | Scan physical SKU, print and reprint same Arabic receipt and count drawer |
| BUY-01 | P0 | PARTIALLY_IMPLEMENTED | Supplier and purchase request approval with stock receipt. Purchasing approval and receiving exceptions | Approve own-scope order and receive only accepted quantities |
| CRM-01 | P0 | VERIFIED_COMPLETE | Company-scoped customer selection and invoice creation. None for pilot | Select same-company customer from invoice journey |
| BI-01 | P0 | IMPLEMENTED_NOT_VERIFIED | Operational dashboard and reproducible export. Snapshot report period and preserve CSV boundaries | Current release exports full CSV matching independent ledger/source aggregate |
| DOC-01 | P0 | IMPLEMENTED_NOT_VERIFIED | Printed document templates, QR and controlled sharing. Arabic print, historical search and role-safe QR open | Authorized user opens correct QR and unauthorized user denied |
| SEC-01 | P0 | VERIFIED_COMPLETE | Single-branch onboarding, sign-in and role isolation. None for pilot baseline | Hosted synthetic acceptance and role downgrade recheck on release |
| SEC-02 | P0 | PARTIALLY_IMPLEMENTED | Hosted parity, credential governance, DR and privacy sign-off. Evidence views or runbooks for admin and restore operators | Independent smoke and restore drill meet agreed RPO/RTO and zero tenant leak |
| SEC-03 | P0 | PARTIALLY_IMPLEMENTED | Release QA, observability and service ownership. Readiness dashboards and actionable error IDs | Pinned clean build, approved staging release and alert routing work |
| SAL-02 | P1 | PARTIALLY_IMPLEMENTED | Quote to order, delivery, then invoice. Quote/order lifecycle and delivery status | Partial delivery and invoice traced without duplicate revenue |
| SAL-03 | P1 | PARTIALLY_IMPLEMENTED | Price policies, discounts and returns reconciliation. Authorized discount and return reason review | Invoice and refund reflect the server price baseline |
| INV-03 | P1 | PARTIALLY_IMPLEMENTED | Lot/serial traceability and replenishment. Lot selection and reorder suggestions | Trace all quantities through returns/transfers |
| BUY-02 | P1 | PARTIALLY_IMPLEMENTED | Three-way matching, supplier returns and landed cost. Match exceptions and vendor credits | Bill number replay once, mismatch visible and returns reconcile |
| CRM-02 | P1 | NOT_IMPLEMENTED | Leads, activities and loyalty points. Lead pipeline and transactional points dashboard | Redeem once and reverse points on return |
| HR-01 | P1 | PARTIALLY_IMPLEMENTED | Employee, attendance and leave workflows. Employee manager/self-service approval flows | Approve leave without leaking employee records |
| PAY-01 | P1 | PARTIALLY_IMPLEMENTED | Payroll draft/approval, liabilities and payment matching. Exception review and controlled pay-run approval | Approved accountant golden run ties to journals and payslips |
| PAY-02 | P1 | BLOCKED | Saudi payroll regime files and statutory calculations. Review export and rejection workflow | Validate sanctioned files with employer acceptance evidence |
| BI-02 | P1 | PARTIALLY_IMPLEMENTED | Management, regulatory and dimensioned financial reporting. Filter, drilldown and export lineage | Approved tie-out against accountant reference |
| AI-01 | P1 | PARTIALLY_IMPLEMENTED | Scoped assistant readings with production provider and fallback policy. Role-scoped source display and provider failure status | Allowed tools succeed with real approved provider and clear errors within quota |
| AI-02 | P1 | IMPLEMENTED_NOT_VERIFIED | Assistant invoice receipt and purchase draft confirmations. Show exact context and amounts at review, cancel/confirm/retry distinctly | Local and staging traces show no confirmation replay or stale-balance double collection |
| ECM-01 | P1 | NOT_IMPLEMENTED | Saudi store connector and event synchronization. Connect stores, alert on conflicts and monitor sync | Replayed event creates one order and one inventory effect |
| DOC-02 | P1 | PARTIALLY_IMPLEMENTED | Configurable workflow approval and document lifecycle. Approval queues, versioning and retention UI | Configure a validated approval route and trace every transition |
| HR-02 | P2 | PARTIALLY_IMPLEMENTED | Recruitment, employee records and self-service maturity. Recruitment transitions and employee document views | Clearly separate applicants and employment files |
| AI-03 | P2 | PARTIALLY_IMPLEMENTED | Forecasting, engineering automation and evaluation. Evidence-backed forecasts and human review | Published model quality evaluation and action approvals |
| MFG-01 | P2 | NOT_IMPLEMENTED | BOM, MRP and production work orders. Planning and production execution | Complete one work order and balance actual consumption |
| PRJ-01 | P2 | NOT_IMPLEMENTED | Projects, timesheets, job costing and billing. Task and time approvals, project cost views | Approved timesheet billed once with costing trail |

## Release-critical findings

- Opening accounting, bank/AP tie-out, period controls and reversals need accountant-approved evidence. See FIN-02, FIN-03 and POS-02.
- Saudi tax readiness differs by invoice type and taxpayer. SDK fixtures and mocked submissions leave authority acceptance open. See ZAT-01 through ZAT-03.
- Printer, scanner, physical cash and QR sharing require branch acceptance. See POS-03 and DOC-01.
- Reconcile Git, hosted schema and deployment configuration before freezing a release candidate. See SEC-02 and SEC-03.
- Gate AI and workflow automation on independently reviewed access, reliability and configuration.
