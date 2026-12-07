# Sprint 2 isolated acceptance and exceptions

Financial base `5a7343d2c934850c113c342aa09206e45ba74d29`. Development branches keep parity and financial controls separate. Commercial workflow coverage stays 6/36. No hosted changes.

| Ticket | Isolated implementation and remaining work |
|---|---|
| FIN-005 | Partial. Historical-cutoff aging and posted-journal branch scope. Existing single-invoice receipt and replay retained. Multiple invoice allocation, advances, statements, configurable buckets and historical corrections remain open. |
| FIN-006 | Existing payable approval retained. No supplier invoice/settlement posting or validated AP aging in this sprint. |
| FIN-007 | Partial. Header-based CSV preview and a replay-safe GL opening draft. Company-wide approval workflow retained. Excel, opening subledgers, inventory mapping and full opening sign-off remain open. |
| FIN-008 | Open. No statement import/matching or fee posting delivered. |
| FIN-009 | Partial. As-of AR control and subledger comparison. AP, bank, cash and inventory are open. |
| FIN-010 | Partial. Non-overlapping financial ranges, locking and audited reopening. Existing journal and inventory writes inherit database enforcement. Full date and operation matrix and fiscal year configuration remain open. |
| FIN-011 | Partial. Read-only preview of pending and imbalanced journals and AR difference. Annual close, approval and retained earnings are open. |

The requested combined fixture independently calculates bank SAR 10,125 and trial balance SAR 12,450 each side. Its other expected balances are AR zero, AP SAR 1,300, inventory SAR 2,000, input VAT SAR 300, output VAT SAR 150, revenue SAR 1,000, bank fee SAR 25 and capital SAR 10,000. There is no actual result for this combined fixture because supplier invoice/settlement and bank posting are open.

The existing eight-journal SAR scenario was rerun with additional controls. A SAR 115 invoice showed SAR 75 outstanding after the first receipt and zero after settlement. Aging and the AR control reconciled to zero after settlement. Another branch got no results and another company was denied. The opening intake created one draft, replay returned its ID, a new request on the same company was rejected, and unbalanced input was rejected. Lock tests rejected manual posting and stock receipt and verified unchanged journal/stock counts and an authorized reopening in the audit log. Closing preview had zero imbalanced journal entries and explicitly reported pending AP, inventory, bank and accountant approval. No closing journal was requested.

Run `node database/tests/financial-sprint1.mjs` for the PGlite run. See [Sprint 1 setup](PHASE_1C_SPRINT_1_TEST_REPORT.md) for running the same script against native PostgreSQL and local PostgREST using `--native`. Browser QA uses synthetic HTTP responses. Full isolated Auth, Storage and Edge coverage requires a Docker daemon, Supabase CLI and isolated service access.

Before Sprint 3, approve control accounts, supplier recognition and bank/fee policy. Validate opening subledgers, settle the outstanding parity and Auth gates, and rehearse the full dated transaction and recovery scenarios. No financial AI tools were enabled.
