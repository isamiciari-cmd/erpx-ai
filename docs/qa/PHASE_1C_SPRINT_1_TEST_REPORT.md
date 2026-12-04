# Phase 1C Sprint 1 acceptance

Approved baseline `380df81a7795a9282daeb2bed7269cb7adc448b7`. Finance is tested independently from the environment-parity changes. Hosted database and Auth settings are unchanged. No accountant sign-off has been given.

## SAR synthetic acceptance

These entries matched independent expectations in PGlite and PostgreSQL 18.4. The latter used concurrent posting calls and real PostgREST 16.6 HTTP checks with synthetic JWTs.

| Source | Debit SAR | Credit SAR |
|---|---|---|
| Opening | Cash 1,000.00 | Equity 1,000.00 |
| Goods receipt, 10 × 30 | Inventory 300.00 | Receipt clearing 300.00 |
| Taxable cash sale | Cash 115.00; COGS 30.00 | Revenue 100.00; VAT 15.00; Inventory 30.00 |
| Credit service invoice | Receivables 115.00 | Revenue 100.00; VAT 15.00 |
| Receipts | Cash 40.00 and 75.00 | Receivables 40.00 and 75.00 |
| Manual adjustment and reversal | Cash 10.01; Equity 10.01 | Equity 10.01; Cash 10.01 |
| Total | **1,695.02** | **1,695.02** |

Eight posted journals and eight financial audit events. Period movements were 695.02 each side and closing trial balance was 1,530.00 each side. Receivables closed at zero, cash at 1,230.00, inventory at 270.00 and cash-shift variance at zero. General ledger totals match the trial balance by account. Parent rollups and running balances are independently exercised by application tests. The sale posted inventory cost separately from revenue/VAT.

## Test environments and limits

- `node.exe database/tests/financial-sprint1.mjs` passes the synthetic reconciliation and negative checks, including duplicate/account-cycle/foreign-parent rejection, used-account deletion, balanced posting, direct posting denial, reversal replay, branch access, demotion and audit immutability. The deferred constraint rejects a trusted direct unbalanced posting at transaction end.
- For real PostgreSQL set `AI_LOCAL_PREVIEW=true` and `ERPX_QA_POSTGRES_DEPENDENCIES` to the directory containing the local embedded PostgreSQL and pg modules. Optionally configure `ERPX_QA_POSTGREST_BINARY` and its runtime DLLs on PATH, then run `node.exe database/tests/financial-sprint1.mjs --native`. PostgreSQL concurrency posted once. PostgREST returned eight own-branch journals and embedded lines, denied other branch/company, cashier and anonymous requests for financial data, and rejected direct posted insertion.
- All 65 baseline SQL checks and the release-boundary test passed. A separate two-connection checkout confirmed one completed sale with one payment, movement and journal, and zero remaining stock. Existing local browser checks also exercised receipt print/reprint. Auth lifecycle and full hosted-equivalent behavior remain open.
- The application suite adds coverage for exact running balances, nested rollups and zero-value native POS lines. Local TypeScript, build and deployment-artifact scan passed. The high dependency threshold passed, with one existing moderate finding. Check CI against the exact branch commit.
- Chromium passed 60 route checks, 23 interactions, nine security checks and one printing interaction. The two new interactions cover the account template, branch filtering, journal audit and trial balance in English desktop and Arabic mobile. Browser HTTP responses are synthetic and separate from the real financial API test.

The approved workflow coverage remains 6/36. Keep Sprint 1 isolated, complete the environment and accountant acceptance gates, then prioritize approved opening balances, receivables/payables reconciliation and period locks before closing and statutory reports. Preserve the existing assistant authorization. Additional AI financial tools and links to stock receipt details remain open.
