# ERPX-AI Commercial Release V1.0 criteria

**Current decision: hold commercial general availability.** The prior synthetic one-branch technical journey is a baseline for staged field acceptance. Release sign-off applies to a named artifact and actual workflows.

| Gate | Owner | Required evidence | Phase 0 result |
|---|---|---|---|
| Scope and account setup | Product owner and branch manager | Signed roster, approved branch/warehouse and tax scope, opening shift, Arabic/English navigation and support contacts | One synthetic branch passed historically. Field scope pending. |
| Release artifact | Development and QA | Clean install, typecheck, build, all applicable suites, staging manifest and approved rollback, exact hashes for web and backend | Local check/build passed on current dirty tree. Clean CI and full staging parity still pending. |
| Tenant and access | Security and QA | Two companies, anon and delegated role matrix across UI/Data API/RPC/Edge, role revocation with open session, locked down credentials and logs | Historical hosted synthetic and local checks passed in scope. Full release-specific coverage pending. |
| Fiscal integrity | Customer accountant | Opening TB, cash/bank, AR/AP and stock values tie out. Confirm daily and period close, error handling and compensating documents. | Individual technical flows verified. Accountant sign-off and full reconciliation pending. |
| ZATCA | Customer accountant and integration owner | Applicability decision for taxpayer and invoice types. SDK, authorized simulation, EGS/CSID lifecycle, retrieval and reconciliation of official artifacts, plus applicable onboarding evidence. | Unclosed. SDK and mocks alone do not meet the gate. |
| POS and returns | Branch manager and QA | Physical barcode scan, protected checkout and cash reconciliation, Arabic print and no-write reprint. Validate mixed tender and refunds on applicable configuration. | Synthetic cash checkout passed in prior runs. Hardware and exception paths pending. |
| Recovery and operations | Development, security and operations | Monitored error paths, backups and measured restore with synthetic reconciliation. Approve operational backup scope, RPO/RTO and incident contacts. | Review evidence and rehearse controlled restore. |
| AI if enabled | Product and security owners | Provider limits and privacy approved, role and branch access verified, no unrestricted database queries, explicit reviewed operations and replay safety | Local and historical evidence only. Keep writes gated until acceptance. |

Stop on any tenant leak, authorization bypass, duplicate financial effect, ledger imbalance, unverified applicable authority workflow, missing accountant evidence or failed release/restore control. Record sign-off owner, date, test scope, report path, release commit and exception decision for each gate.

Use the [branch sign-off worksheet](../FIRST_BRANCH_FIELD_ACCEPTANCE.md), [audit](../audit/SYSTEM_CAPABILITY_AUDIT.md) and [backlog](PRODUCT_BACKLOG.md).

## Phase 1A/B decision

Commercial Release V1.0 remains on hold. The candidate has local evidence for a clean dependency install, build, browser acceptance and an isolated database restore. Hosted inspection was read-only. Exact staging parity, CI validation, full tenant and Storage behavior, a staged restore and the accountant, branch and applicable ZATCA gates remain open. [Phase 1A/B tests](../qa/PHASE_1AB_TEST_REPORT.md)

After owner approval for Phase 1C, first reconcile and provision the hosted-equivalent isolated baseline, then run the role matrix and Auth/Storage verification, exercise backup and rollback, and approve the exact staging artifact. Billing or Auth changes, hosted migration application, provider activation and commercial deployment require their own owner decisions. Record the accountant's reconciliation, branch hardware and applicable ZATCA evidence against the candidate before signing release.

Phase 1B.1 keeps the hold in place. Use the [acceptance record](../qa/PHASE_1B1_ACCEPTANCE_REPORT.md) and [financial plan](PHASE_1C_FINANCIAL_BACKLOG.md) for owner review.

Sprint 1 remains isolated from the approved release candidate. Require environment parity, full finance role coverage through Auth, PostgREST, Storage and Edge, and the [accountant sign-off](../qa/ACCOUNTANT_ACCEPTANCE_CHECKLIST.md) before integrating. [Sprint QA](../qa/PHASE_1C_SPRINT_1_TEST_REPORT.md)

Sprint 2 remains isolated. Commercial approval also requires reconciled opening schedules, completed AR/AP/bank/inventory controls, a staged locking and recovery rehearsal, and an approved financial closing policy. [Sprint 2 evidence](../qa/PHASE_1C_SPRINT_2_TEST_REPORT.md)
