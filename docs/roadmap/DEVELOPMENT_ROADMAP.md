# ERPX-AI development roadmap

## Release assumptions

V1.0 is an assisted first commercial release for Saudi trading and retail at one branch. Include applicable statutory invoice and return flows. Validate mixed tender with the branch if needed. Keep AI writes, manufacturing, projects, broad payroll and store integrations out of V1.0 unless the release scope is expressly expanded. Keep existing architecture and features. The estimates are planning ranges and require owner and accountant review.

| Sequence | Workstream | Exit evidence |
|---|---|---|
| Phase 0 | Audit, classifications, evidence and backlog | Reviewed evidence register. No implementation or production change. |
| 1 | Agree branch/customer workflows, baseline candidate, approved staging, clean CI and operating model. Start authority simulation onboarding and security readiness in parallel. | Named owner for every gate, reproducible build, manifest of frontend and DB/Edge versions, approved test accounts. |
| 2 | Complete ledger controls, opening balances, bank/AP/VAT reconciliation, counts and receipt workflow. Revalidate the proven invoice/POS slices against the candidate. | Accountant signs balanced journals, matching stock and ledger opening balances and replay-safe operation. |
| 3 | Verify regulated invoice flows and POS exception paths, including required ZATCA clearance and reporting, notes, returns and tender reconciliation. | Sanitized authority evidence per taxpayer and invoice type, end-to-end audit and reconciliation evidence. |
| 4 | Pilot field devices, access and recovery, then controlled launch. | Printer/scanner and bilingual field test, documented support, restore verification, release approval and rollback checkpoint. |
| 5 | P1 competitive enhancements. Managed AI read and confirmation workflows, customer loyalty, approval flows, certified connector and payroll work as scoped. | Each module independently passes its API, authorization, financial and support evidence gates. |
| 6 | P2 advanced expansion. Manufacturing, projects and forecast automation. | Extend proven stock, accounting and authorization contracts with domain-specific approval. |

## Effort

The P0 bottom-up estimate is **141–242 engineering and QA person-days** from the detailed backlog. This includes revalidation of verified pilot slices. At three effective contributors and five working days per week the unconstrained arithmetic is about **10–17 working weeks**, rounded up. Allow **12–22 calendar weeks** for handoffs, staged release validation and review, assuming external test access is secured early. External authority onboarding, audited legal/compliance review and physical equipment scheduling can extend the critical path and have no guaranteed duration here. The estimate excludes all P1/P2 tasks and any later implementation approval.

Separate plans: [backlog and estimates](PRODUCT_BACKLOG.md) · [release gate matrix](COMMERCIAL_RELEASE_CRITERIA.md).
