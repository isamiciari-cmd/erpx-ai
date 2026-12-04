# Accounting architecture

The existing `chart_of_accounts`, `journal_entries`, `journal_entry_lines` and `audit_logs` are the ledger and evidence sources. Manual workflow drafts remain in `business_records` until the existing approval flow creates a native journal. POS, invoice issuance, receipts and inventory continue to call their established transactional RPCs. No second journal store or posting service was introduced.

`20261204000400_financial_posting_controls.sql` adds chart metadata, branch and reversal references, a shared database posting guard, and scoped journal history. Before integration with a release candidate, reconcile existing posted entries, account hierarchy, branch history and price/cost policy against a hosted-equivalent isolated clone. Do not apply this file to the hosted project as part of Sprint 1.
