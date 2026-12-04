# Accounting assumptions pending approval

- The synthetic acceptance company uses SAR and two decimal places. VAT examples assume a taxable transaction at the configured 15% rate. The existing invoice and POS engines determine tax by line and current configuration.
- Cash sale recognizes cash, revenue and VAT. Credit issue recognizes receivables, revenue and VAT. Receipts settle receivables without recognizing sales revenue again.
- The existing goods receipt uses the configured product cost and a goods-receipt clearing account. Cash POS posts configured catalog cost to COGS. The service invoice in the acceptance scenario has no stock cost. No change was made to costing policy. The accountant must approve whether the current configured costing process and clearing treatment fit the business.
- The existing date logic is preserved, with a future posting guard. Fiscal period locks, historical branch backfill, multi-currency and opening import with reconciliation need separate approval and implementation. For branch-less invoices, a new journal uses the issuing actor's active branch when assigned. Receipts prefer the invoice posting branch when the payment itself lacks a branch.
- Manual reversals retain the original journal and post a correcting entry on the current date. Authority-related corrections, returns and payable recognition remain in their respective accounting workflows.

Sprint 2 adds range locking and a read-only close preview. The fee treatment, fully recoverable input VAT and perpetual inventory assumptions supplied for the proposed acceptance are fixture assumptions only. Obtain accountant approval for AP control, bank account mapping, retained earnings and ledger cutoff before enabling their posting workflows.
