# Financial account mappings and explicit fixture policy

Sprint 2B adds source documents over the existing journal tables, immutable-posting guards, deferred balance constraint, audit trail and financial-date advisory lock. No production chart, tax policy or accountant approval is seeded.

## Configuration

A company-wide active finance operator configures an active posting account using `configure_financial_mapping(p_company,p_key,p_account,p_reason)`. The account must belong to the company and have the required type. A mapping that has been used by posted journal lines cannot silently move to another account. Use a separately reviewed account migration for that case. Configuration is audited.

| Mapping key          | Required account type | Use                                                          |
| -------------------- | --------------------- | ------------------------------------------------------------ |
| `receivables`        | asset                 | Customer invoice and allocated receipt control               |
| `payables`           | liability             | Supplier invoice and payment control                         |
| `inventory`          | asset                 | Supplier inventory acquisition and operational stock         |
| `input_vat`          | asset                 | Explicitly recoverable purchase VAT                          |
| `output_vat`         | liability             | Invoice and POS output VAT                                   |
| `revenue`            | revenue               | Invoice and POS sales                                        |
| `bank_fees`          | expense               | Bank-statement fee adjustment, with no separate VAT          |
| `capital`            | equity                | Reviewed opening capital                                     |
| `retained_earnings`  | equity                | Separately approved fiscal-year closing                      |
| `receipt_clearing`   | liability             | Existing goods receipt awaiting supplier recognition         |
| `customer_advances`  | liability             | Unallocated customer receipt and later application           |
| `cash`               | asset                 | Optional existing cash receipt and POS settlement override   |
| `bank_settlement`    | asset                 | Optional existing electronic receipt/POS settlement override |
| `cost_of_goods_sold` | expense               | Optional existing POS cost override                          |

New supplier and bank workflows require explicit mappings and a configured bank register. Existing invoice, receipt, stock and POS commands use the configured control when present and retain their existing legacy account resolution otherwise. Migration `10004` changes only known account selector statements in those command definitions; an unrecognized command body aborts migration replay. The original source checks, calculation, authorization, idempotency and journal references are retained.

`save_bank_account(p_company,p_id,p_branch,p_name,p_account,p_currency)` links one company asset posting account to a bank register. Its posting account, branch and currency are immutable after creation. Current workflows support the company's functional currency; they do not pretend that multiple currencies can be summed or converted. A branch user can operate only on a register in that exact active branch. Company-wide registers are limited to company-wide finance operators.

`configure_financial_policy(p_company,p_policy,p_reason)` requires an explicit policy object:

```json
{
  "currency_code": "SAR",
  "inventory_system": "perpetual",
  "recoverable_input_vat": true,
  "aging_buckets": [30, 60, 90]
}
```

This is the synthetic acceptance policy. Its persisted `review_status` is always `pending_accountant_review`. Engineering tests never change it to accountant-approved. The company currency must match. Posted supplier documents prevent silently replacing the accounting policy.

Supplier lines contain product, warehouse, positive whole quantity, unit cost and explicit VAT rate. The server recomputes each net amount and VAT rounded to two decimal places. Inventory uses the existing catalog standard-cost model. Supplier unit cost must equal that configured cost; purchase-price variance requires an additional accountant-approved policy and is rejected. Changing the cost of supplier-acquired stock while it remains on hand requires a revaluation workflow and is rejected. The mandatory fixture uses fully recoverable input VAT and matching catalog cost.

## Workflow and conservation

- Supplier bill: `draft → submitted → approved → posted`. The approver must differ from the creator. Posting inserts both physical stock movement and the inventory/input-VAT/AP journal in one transaction. A purchase approval alone receives no stock.
- Supplier payment: selected posted bills must have the same supplier, branch, currency and eligible date. Positive allocations must sum exactly to the payment and cannot exceed outstanding balances. The bill approver cannot execute its payment. Locked bill rows serialize concurrent allocations.
- Customer receipt: one received amount can cover several recognized invoices. The residual is a customer-advance liability. Applying an advance debits that liability and credits AR; it does not debit the bank again.
- Bank import: signed rows must reconcile opening plus movement to closing; external IDs are unique per bank. Importing a statement creates no financial journal. Matches conserve both statement and native bank movements. A negative unmatched fee can create a balanced expense/bank journal and match it atomically. Another operator approves a fully matched statement only when its opening and closing balances match the native ledger.
- Opening GL intake: native CSV draft, separate review and native journal posting, with immutable intake evidence and replay-safe posting. Opening subledger schedules are a separately tracked remaining gate at the initial checkpoint; see technical notes for subsequent implementation.
- Annual close: a complete fiscal year is prepared, independently reviewed against a journal fingerprint, previewed and posted once. Pending journals/bills and nonzero or unavailable reconciliation controls block closing. Income and expense accounts close to configured retained earnings; the fiscal period locks atomically. Ordinary period reopening cannot undo a finalized year.

All new source tables deny client INSERT/UPDATE/DELETE/TRUNCATE and expose only scoped SELECT. Public RPCs require authenticated trusted profiles; private posting/configuration helpers are not executable by clients. Request IDs are conserved per company across command kinds and reject changed payloads. Real GoTrue/Auth acceptance is separate from the SQL identity tests below.

## Reproducible isolated verification

From the dedicated financial-controls worktree:

```powershell
node database/tests/financial-sprint1.mjs
node database/tests/financial-sprint-two-b.mjs
$env:AI_LOCAL_PREVIEW='true'
$env:ERPX_QA_POSTGRES_DEPENDENCIES='<local directory containing embedded-postgres and pg modules>'
node database/tests/financial-sprint-two-b.mjs --native
```

The native runner creates a new cluster on an automatically reserved `127.0.0.1` port. It accepts no database connection URL and cannot reuse a hosted database. Both SQL runners use synthetic SQL identities and explicitly report that they are not real Supabase Auth lifecycle evidence.

The mandatory seven-transaction proof is captured before closing: bank 10,125; AR zero; AP credit 1,300; inventory 2,000; input VAT 300; output VAT credit 150; revenue credit 1,000; fee expense 25; capital credit 10,000. Closing trial-balance debit and credit are both 12,450. AR/AP/bank/inventory control differences are independently zero. Annual closing is a later separately reported test phase; it transfers net income 975 to retained earnings.

No hosted database, Auth, Storage, provider or production deployment is part of these commands. Accountant policy acceptance, real local Supabase role/lifecycle acceptance and integrated release approval remain separately evidenced gates.
