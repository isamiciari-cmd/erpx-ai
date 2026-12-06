# Integrated Sprint 2B financial acceptance

Evidence checkpoint: 2026-12-05, business date **2026-12-05**. This records actual local Supabase GoTrue/PostgREST execution, separately from SQL-engine tests and pending browser/recovery/annual-close acceptance. It supersedes the implementation status in the earlier [Sprint 2 report](PHASE_1C_SPRINT_2_TEST_REPORT.md), preserving that report as historical evidence.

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
| FIN-005 AR             | Multi-invoice receipts, unallocated advances/application, statements, configurable aging, mapped legacy receipt compatibility, scoped historical evidence guard.            | 18-group cycle/exception suite; five selective historical-cutoff groups.                                         | Issued service invoice, partial/full receipts, concurrent replay and zero AR control passed.                                                                        | Native workspaces wired. Actual browser evidence pending at this checkpoint; multi-invoice/advance and historical exception cases are SQL-verified, not claimed in this seven-operation GoTrue cycle.                            |
| FIN-006 AP             | Server-computed supplier bill, independent review, atomic stock/input-VAT/AP posting, partial/multi-bill allocation, segregated payment, aging/statement and replay.        | 18-group suite; unsupported nonrecoverable-VAT rollback in nine-group source/opening suite.                      | Supplier bill 2,300, stock receipt once, payment 1,000, self-payment denial and AP 1,300 passed.                                                                    | Native AP workspace wired; actual browser evidence pending. Standard-cost purchase-price variance remains rejected without an approved policy.                                                                                   |
| FIN-007 opening        | GL CSV plus immutable detailed customer/supplier/inventory schedules, control tie-outs, separate review, stock at native posting, opening settlements/aging and statements. | Nine groups passed in PGlite and separate concurrent native PostgreSQL; unsupported GL-only controls rejected.   | Reviewed opening capital 10,000 and posting replay passed.                                                                                                          | Opening schedule/settlement workspaces implemented. Detailed AR/AP/stock opening is SQL-verified; its actual Auth/browser journey is not claimed here. CSV and structured schedules are supported; Excel parsing is not claimed. |
| FIN-008 bank           | Bank register, validated statement import, signed split allocation, unmatch, fee adjustment, source uniqueness and independent approval.                                    | 18-group cycle plus fee-unmatch/different-request uniqueness regression.                                         | Statement import, fee 25, matching, independent approval and replay passed; bank reconciled to 10,125.                                                              | Native workspace wired; actual browser evidence pending. No live bank-provider API or certification claimed.                                                                                                                     |
| FIN-009 reconciliation | Cutoff AR/AP/inventory/bank controls, opening details/settlements included, missing controls reported unavailable.                                                          | Mandatory scenario and opening/exception suites.                                                                 | All four controls `ready:true`, differences zero at the same business date.                                                                                         | Reconciliation workspace wired; actual browser evidence pending. Historical catalog-cost/adjustment limitations and missing historical correction evidence remain explicit.                                                      |
| FIN-010 periods        | Native shared posting-date lock inherited by financial commands, authorized audited reopening, concurrent serialization, finalized-year reopen denial.                      | Locked invoice issue/AR/AP/stock matrix, legacy lock/concurrency suite and annual-lock tests.                    | The seven-operation cycle deliberately leaves the financial year open. Full period-control actual Auth/browser acceptance is not inferred from transaction success. | Period interface wired; production fiscal calendar, business-day cutoff and responsibility require accountant acceptance.                                                                                                        |
| FIN-011 closing        | Prepare, preview, independent review/fingerprint, once-only income/expense closing to retained earnings and atomic fiscal-year lock.                                        | Separate phase after captured pre-close evidence verified retained profit 975 and replay in native/PGlite tests. | **Deferred** until actual browser and disaster-recovery acceptance. Prepared runner exists; no actual annual-close result is claimed at this checkpoint.            | Closing interface implemented. Actual published/local browser close and accountant approval are pending.                                                                                                                         |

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

At this documentation checkpoint, **actual browser, disaster-recovery and annual-close financial proofs remain pending**. Their future reports must be reviewed against the same synthetic source fixture before updating this record. No mocked response is counted as actual backend evidence.

The fixture explicitly assumes SAR, accrual accounting, 15% standard VAT, fully recoverable input VAT, perpetual inventory, a service sale without stock consumption and a bank fee without separate VAT. Stored policy status remains `pending_accountant_review`. No real accountant has approved the chart, mapping, tax, costing, fiscal period or closing policy through this work.

Hosted Supabase and production deployment are outside this acceptance. Commercial Release V1.0 remains on hold pending the owner's release review and the [accountant checklist](ACCOUNTANT_ACCEPTANCE_CHECKLIST.md).
