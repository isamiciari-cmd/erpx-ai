# Accountant acceptance checklist

Company and branch ______ · Assessment date ______ · Build and database revision ______

- [ ] Chart headings, posting accounts, account codes and classifications approved.
- [ ] Opening inventory quantities and cost, cash, bank, AR and AP matched to approved records.
- [ ] Treatment of inventory receipts, clearing, COGS, VAT categories and rounding accepted.
- [ ] Cash and credit posting, partial payments, eligible manual reversal and audit entries reconciled.
- [ ] Opening, period and closing debits and credits tie out to the ledger and subledgers.
- [ ] Confirm branch scope, historical attribution, currency, authorization and period-close requirements.
- [ ] Confirm applicable refunds, mixed payments, and ZATCA paths and attach separate evidence.

Differences or scope exceptions ______

Accountant name and signature ______ · Date ______

Sprint 2 additional gates: approve period boundaries and reopening responsibility, reconcile the opening schedules to control accounts, review receivable cutoff, verify supplier liability and VAT treatment, reconcile imported bank statements and approve the year-end closing policy.

## Sprint 2B evidence supplied for review — not accountant approval

As of 2026-12-05, the actual local GoTrue/PostgREST synthetic cycle has passed. The integration artifact `.tmp/infrastructure/local-financial-report.json` reports seven native posted journals, bank 10,125 SAR, AR zero, AP 1,300 SAR, inventory 2,000 SAR, input VAT 300 SAR, output VAT 150 SAR, revenue 1,000 SAR, fee expense 25 SAR and capital 10,000 SAR. Trial-balance debit and credit are 12,450 SAR each. AR/AP/inventory/bank reconciliation differences are all zero.

The supplied fixture policy is SAR, accrual, 15% VAT, fully recoverable input VAT, perpetual inventory, service sale without stock consumption, and no separate VAT on the bank fee. Its recorded status remains `pending_accountant_review`. Synthetic technical reviewers are test actors, not substitutes for the accountant named below. No boxes are checked on the accountant's behalf.

- [ ] Approve the actual company chart, posting classifications, control mappings and bank register ownership; distinguish production policy from the synthetic test chart.
- [ ] Reconcile opening customer, supplier and inventory schedules to approved external records and their GL controls. Confirm quantities, unit cost, valuation basis, due dates and duplicates. Technical schedule tests do not certify real opening balances.
- [ ] Approve whether standard-cost supplier acquisition fits the business. Purchase-price variance and nonrecoverable VAT capitalization/expense are blocked until an appropriate policy exists; do not work around the rejection.
- [ ] Verify invoice net 1,000 plus VAT 150; confirm the service has no inventory consumption and the two receipts settle 1,150 without repeating revenue.
- [ ] Verify supplier net 2,000 plus input VAT 300, physical receipt ten units, AP recognition 2,300 and allocated supplier payment 1,000. Approve segregation of creator, reviewer and payer.
- [ ] Inspect the actual bank statement, signed matches and fee reference. Approve the fee's zero separate VAT treatment for the applicable evidence, not as a general banking tax rule.
- [ ] Review period dates, business-day timezone, lock/reopen responsibility, correction dates and retention. Missing historical cancellation/refund evidence is reported unavailable; it is not reconstructed by assumption.
- [ ] Review and accept independent AR/AP/inventory/bank reconciliation evidence at the same cutoff; investigate every nonzero or unavailable control.
- [ ] Review the actual separate-company seven-operation browser proof, original 34-migration recovery, and the separate **passed final 35-migration post-close restore/application evidence**. The final drill restored 112 tables/two sequences/four files in 14.999 seconds and passed seven real application checks with the original passwords, retained credit 975, year lock and unchanged eight-journal close replay. Technical success does not approve the real company's opening records or recovery objectives.
- [ ] Approve a full fiscal year and retained-earnings policy for the real company. Actual local GoTrue accountant/reviewer/admin closing transferred synthetic net income 975, locked the period, and returned the same source on concurrent replay. Independent evidence preserves the seven-source pre-close trial balance 12,450, reports one closing journal/audit, and a distinct post-close trial balance 12,425. Synthetic actors do not constitute accountant approval of production policy.
- [ ] Confirm that changes to a finalized close require a separately controlled reversal, and that an ordinary period reopen does not silently undo annual closing.
- [ ] Attach applicable statutory, VAT/ZATCA, branch operational and production readiness evidence. This local financial acceptance does not certify those matters.

Read [Integrated financial acceptance](INTEGRATED_FINANCIAL_ACCEPTANCE.md), [account mapping configuration](../finance/ACCOUNT_MAPPING_CONFIGURATION.md), [opening subledgers](../finance/OPENING_SUBLEDGER_WORKFLOWS.md) and [historical evidence rules](../finance/HISTORICAL_RECEIVABLE_EVIDENCE.md). Distinguish actual local Auth/UI/final35-DR/annual engineering evidence, SQL-only exception cases and final integrated-revision CI in the ticket matrix. Every approval checkbox above remains for the actual accountant.

Accountant decision: pending / approved with listed conditions / rejected ______

Approved policy version and chart/mapping revision ______

Outstanding differences and required corrections ______

Accountant name, professional capacity and signature ______ · Date ______

Owner authorization and intended deployment scope ______ · Date ______
