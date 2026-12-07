# Integrated Sprint 2B financial acceptance

Evidence checkpoint: 2026-12-05, business date **2026-12-05**. This records actual local Supabase GoTrue/PostgREST execution, separately from SQL-engine tests and pending browser/recovery/annual-close acceptance. It supersedes the implementation status in the earlier [Sprint 2 report](PHASE_1C_SPRINT_2_TEST_REPORT.md), preserving that report as historical evidence.

Browser addendum: **2026-12-06**. The actual browser cycle below passed in a separate synthetic company; the original source scenario was independently verified unchanged. Recovery and annual-close proofs remain separate evidence.

## Actual local business cycle

Authoritative local artifact: `.tmp/infrastructure/local-financial-report.json` in the integration worktree. Its format is `erpx_actual_local_financial_acceptance_v1`, project is `erpx-ai-sprint2b-20261205`, and `passed` is `true`. The synthetic company ID is `594c8e92-9275-44dd-bcd1-093f99d7a9fa`. The artifact finished at **2026-12-05T19:22:37.147Z**.

The runner used real GoTrue password sessions and authenticated PostgREST RPCs for administrator, accountant and independent reviewer. It did not mint JWTs, insert final journals, call hosted services or external providers, or use a service-role client for financial operations. Service-role setup was limited to disposable synthetic master and membership fixtures.

All eleven recorded stages passed: actual Auth sessions, company/master membership, explicit account configuration, reviewed opening, service invoice, customer receipts, supplier invoice/stock, supplier payment, bank/fee matching, independent SQL evidence, and sealed-fixture recovery verification. Encrypted fixture persistence was repaired by rereading existing evidence and resealing the same credentials; the recorded resume performed **no company or financial writes**, no credential reset and no repeat financial cycle.

| Business operation                | Actual native result                                                                               |
| --------------------------------- | -------------------------------------------------------------------------------------------------- |
| Opening capital, 10,000 SAR       | Independently reviewed opening GL posted once; exact replay preserved its source.                  |
| Credit service sale, 1,150 SAR    | Invoice posted net revenue 1,000 and output VAT 150; no inventory consumption.                     |
| Customer receipt, 400 SAR         | Allocated to the recognized invoice; concurrent/same-request calls returned one receipt.           |
| Customer receipt, 750 SAR         | Invoice settled to zero due; no second revenue recognition.                                        |
| Supplier stock invoice, 2,300 SAR | Inventory 2,000 and recoverable input VAT 300 against AP 2,300; one physical receipt of ten units. |
| Supplier payment, 1,000 SAR       | AP reduced to 1,300; bill approver self-payment denied; same-request replay conserved one payment. |
| Bank fee, 25 SAR                  | Expense/bank journal posted with zero separate VAT, matched to its statement line.                 |

These seven operations produced **seven posted native journals**, one supplier stock receipt, ten units on hand, zero customer invoice due and an approved bank statement. All financial amounts were computed by server workflows and independently read through Docker/PostgreSQL queries; expected balances were not inserted as final journals.

## Actual browser financial cycle

The integration artifact `.tmp/infrastructure/local-browser-financial-report.json` has format `erpx_actual_local_financial_browser_v1`, project `erpx-ai-sprint2b-20261205`, and `passed:true`. Playwright ran the real application against local GoTrue and PostgREST, without intercepted response fixtures or mocked API results. All **10 stages** passed, with **19 observed, persisted UI RPC actions** across the complete seven-operation cycle: opening CSV/draft/reload/separate approval/posting; service invoice draft/reload/issue; receipts of 400 and 750; supplier invoice draft/reload/submission/separate approval/stock posting; supplier payment of 1,000; and bank import, fee of 25, four journal matches and independent reconciliation approval.

The actual browser company is `8041fb0b-aac6-46d8-8c3b-af56fd5542c1`, business date **2026-12-06**. Its independently read native ledger has seven posted journals, bank 10,125, AR zero, AP credit 1,300, inventory 2,000, input VAT 300, output VAT credit 150, revenue credit 1,000, bank fee expense 25 and capital credit 10,000. The closing trial balance is **12,450 on each side**; all four native controls are ready with zero difference. These results were produced through the UI, not inserted as final journal fixtures. Service-role setup was restricted to the separate synthetic company, memberships, catalog and explicit account/policy setup; business posting used the actual signed-in UI actors.

The report truthfully distinguishes `companyId` above from `sourceCompanyId:594c8e92-9275-44dd-bcd1-093f99d7a9fa`. Independent Docker/PostgreSQL evidence before and after the browser cycle confirmed `sourceScenarioUnchanged:true`. The browser company was created after the original disaster-recovery backup; browser evidence does not claim that the new company was included in that earlier backup.

All seven financial routes loaded from real scoped sources in **English and Arabic**, at **1440 and 390 pixels**: **28 route cases and 28 screenshots** in `.tmp/infrastructure/financial-browser-artifacts/`. There were zero page errors, zero failed API responses, zero unexpected blocked requests and no document horizontal overflow. Thirty-three optional external font requests were deliberately aborted by the local network guard. Screenshots mask login/password fields, and reports contain no credentials or tokens. Password fixtures remain Windows CurrentUser DPAPI-encrypted with owner/SYSTEM file access.

The first UI attempt exposed a local test configuration boundary: a 90-second JWT lifetime equalled the SDK's 90-second refresh margin and repeatedly interrupted access hydration. The owner changed only the disposable local Auth runtime/configuration to **900 seconds**, after which real UI login passed. The earlier actual 90-second expiration evidence remains a separate security result. Two subsequent selector corrections selected the duplicate invoice CTA explicitly and matched the exact bank-reference cell. Resume checks retained the same company, required native counts to match completed UI milestones, preserved prior failed-attempt history and did not repeat posted openings, receipts, purchases or payments.

The browser runner defaults to an offline plan:

```powershell
node scripts/local-financial-browser.mjs --plan
node --test scripts/local-financial-browser.test.mjs
```

Actual execution requires explicit `--run --config <pinned local-runtime.private.json>`, the owned Docker project label and disposable database marker. It permits fixture sign-in, self-role reads and scoped native workflow requests, rejects direct financial-table mutation and external-provider calls, and deliberately excludes annual-close posting. The three offline network/identity guard regressions passed. `--resume-browser-fixture` is limited to the same encrypted synthetic fixture and validated prior UI milestones; it is not a general replay against an existing company.

## Expected and independently observed pre-close balances

Positive balances below are debit and negative balances are credit in the machine artifact. The presentation uses account nature to avoid treating a liability credit as a negative commercial amount.

| Account                                     | Expected SAR | Actual SAR | Nature |
| ------------------------------------------- | -----------: | ---------: | ------ |
| Bank                                        |       10,125 |     10,125 | Debit  |
| Accounts receivable                         |            0 |          0 | Zero   |
| Accounts payable                            |        1,300 |      1,300 | Credit |
| Inventory                                   |        2,000 |      2,000 | Debit  |
| Recoverable input VAT                       |          300 |        300 | Debit  |
| Output VAT                                  |          150 |        150 | Credit |
| Revenue                                     |        1,000 |      1,000 | Credit |
| Bank fee expense                            |           25 |         25 | Debit  |
| Owner capital                               |       10,000 |     10,000 | Credit |
| Retained earnings before annual close       |            0 |          0 | Zero   |
| Unapplied customer advances in this fixture |            0 |          0 | Zero   |
| **Closing trial balance, debit**            |   **12,450** | **12,450** |        |
| **Closing trial balance, credit**           |   **12,450** | **12,450** |        |
| **Difference**                              |        **0** |      **0** |        |

| Same-cutoff reconciliation | Native GL SAR | Independent subledger SAR | Difference SAR | Ready                      |
| -------------------------- | ------------: | ------------------------: | -------------: | -------------------------- |
| AR                         |             0 |                         0 |              0 | Yes                        |
| AP                         |         1,300 |                     1,300 |              0 | Yes                        |
| Inventory                  |         2,000 |                     2,000 |              0 | Yes; catalog standard cost |
| Bank                       |        10,125 |                    10,125 |              0 | Yes; approved statement    |

## Ticket implementation versus evidence

“SQL verified” means isolated PGlite/native PostgreSQL source-RPC tests with synthetic SQL identities. It is not a claim of real Auth or browser execution. “GoTrue verified” means the actual local report above. Frontend implementation is separate from actual browser acceptance.

| Ticket                 | Implemented backend                                                                                                                                                         | SQL evidence                                                                                                     | Actual local GoTrue/PostgREST evidence                                                                                                                              | Frontend/browser and remaining boundary                                                                                                                                                                                          |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FIN-005 AR             | Multi-invoice receipts, unallocated advances/application, statements, configurable aging, mapped legacy receipt compatibility, scoped historical evidence guard.            | 18-group cycle/exception suite; five selective historical-cutoff groups.                                         | Issued service invoice, partial/full receipts, concurrent replay and zero AR control passed.                                                                        | Actual UI invoice issue and receipts 400/750 passed, with persisted reloads and zero AR. Multi-invoice/advance and historical exception cases remain SQL-verified; their complete browser mutation journeys are not claimed.                            |
| FIN-006 AP             | Server-computed supplier bill, independent review, atomic stock/input-VAT/AP posting, partial/multi-bill allocation, segregated payment, aging/statement and replay.        | 18-group suite; unsupported nonrecoverable-VAT rollback in nine-group source/opening suite.                      | Supplier bill 2,300, stock receipt once, payment 1,000, self-payment denial and AP 1,300 passed.                                                                    | Actual UI draft/reload/submission/separate review/post/stock/payment passed. Standard-cost purchase-price variance remains rejected without an approved policy.                                                                                   |
| FIN-007 opening        | GL CSV plus immutable detailed customer/supplier/inventory schedules, control tie-outs, separate review, stock at native posting, opening settlements/aging and statements. | Nine groups passed in PGlite and separate concurrent native PostgreSQL; unsupported GL-only controls rejected.   | Reviewed opening capital 10,000 and posting replay passed.                                                                                                          | Actual UI opening GL CSV, reload, separate approval and posting passed. Detailed AR/AP/stock opening remains SQL-verified; its complete Auth/browser mutation journey is not claimed. Excel parsing is not claimed. |
| FIN-008 bank           | Bank register, validated statement import, signed split allocation, unmatch, fee adjustment, source uniqueness and independent approval.                                    | 18-group cycle plus fee-unmatch/different-request uniqueness regression.                                         | Statement import, fee 25, matching, independent approval and replay passed; bank reconciled to 10,125.                                                              | Actual UI CSV import, fee, four journal matches and separate approval passed; bank reconciled to 10,125. No external bank-provider API or certification claimed.                                                                                                                     |
| FIN-009 reconciliation | Cutoff AR/AP/inventory/bank controls, opening details/settlements included, missing controls reported unavailable.                                                          | Mandatory scenario and opening/exception suites.                                                                 | All four controls `ready:true`, differences zero at the same business date.                                                                                         | Actual UI reconciliation reads passed in EN/AR desktop/mobile, with independent four-control tie-outs. Historical catalog-cost/adjustment limitations and missing correction evidence remain explicit.                                                      |
| FIN-010 periods        | Native shared posting-date lock inherited by financial commands, authorized audited reopening, concurrent serialization, finalized-year reopen denial.                      | Locked invoice issue/AR/AP/stock matrix, legacy lock/concurrency suite and annual-lock tests.                    | The seven-operation cycle deliberately leaves the financial year open. Full period-control actual Auth/browser acceptance is not inferred from transaction success. | Period page loaded in actual EN/AR desktop/mobile checks. Period lock/reopen mutations were not exercised by this browser cycle; fiscal policy and responsibility require accountant acceptance.                                                                                                        |
| FIN-011 closing        | Prepare, preview, independent review/fingerprint, once-only income/expense closing to retained earnings and atomic fiscal-year lock.                                        | Separate phase after captured pre-close evidence verified retained profit 975 and replay in native/PGlite tests. | **Deferred** until actual browser and disaster-recovery acceptance. Prepared runner exists; no actual annual-close result is claimed at this checkpoint.            | Closing page loaded in actual EN/AR desktop/mobile checks. Annual-close browser mutations and accountant approval are not inferred from the seven-operation cycle.                                                                                                                         |

## Reproducible engineering checks

From the dedicated financial worktree:

```powershell
node database/tests/financial-sprint1.mjs
node database/tests/financial-sprint-two-b.mjs
node database/tests/financial-opening-schedules.mjs
node database/tests/financial-historical-cutoffs.mjs
```

The new suites pass **18 + 9 + 5 test groups**; these are groups, not a fabricated count of all individual assertions. Separate fresh native PostgreSQL runs passed the 18-group scenario and nine-group opening suite, including competing independent connections. The legacy eight-journal scenario remains balanced at gross debit and credit 1,695.02 each. CI runs all three new PGlite entry points after the existing financial suite.

Actual local execution uses `scripts/local-financial-acceptance.mjs --run --config <explicit pinned local-runtime.private.json>`. Its default is an offline plan. It is not an instruction to use hosted credentials or mutate an existing company. The prepared annual-close runner likewise defaults offline and requires matching passed financial, browser and recovery reports plus the sealed existing fixture before it can run.

## Pending evidence and decisions

The original 2026-12-05 checkpoint left browser, recovery and annual-close proofs pending. The 2026-12-06 browser addendum above records actual acceptance in a separate UI company and independently preserves the original source scenario. Recovery and annual-close results must be reviewed in their separate artifacts; browser success alone does not establish either result. No mocked response is counted as actual backend evidence.

The fixture explicitly assumes SAR, accrual accounting, 15% standard VAT, fully recoverable input VAT, perpetual inventory, a service sale without stock consumption and a bank fee without separate VAT. Stored policy status remains `pending_accountant_review`. No real accountant has approved the chart, mapping, tax, costing, fiscal period or closing policy through this work.

Hosted Supabase and production deployment are outside this acceptance. Commercial Release V1.0 remains on hold pending the owner's release review and the [accountant checklist](ACCOUNTANT_ACCEPTANCE_CHECKLIST.md).
