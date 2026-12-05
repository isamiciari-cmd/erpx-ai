# Opening subledgers and source protections

Additive migration `20261205010005_opening_subledger_workflows.sql` extends the initial Sprint 2B checkpoint. Existing `10000`–`10004` are retained unchanged.

`prepare_financial_opening(p_company,p_date,p_request,p_lines,p_schedules)` reuses the existing reviewed GL intake and native posting engine. `p_lines` uses the existing `account_id,debit,credit` shape. `p_schedules` is an array of explicit source facts:

```json
[
  {
    "kind": "customer",
    "entity_id": "<customer UUID>",
    "amount": "500.00",
    "due_date": "2026-12-05",
    "reference": "AR-OPEN"
  },
  {
    "kind": "supplier",
    "entity_id": "<supplier UUID>",
    "amount": "400.00",
    "due_date": "2026-12-05",
    "reference": "AP-OPEN"
  },
  {
    "kind": "inventory",
    "entity_id": "<product UUID>",
    "warehouse_id": "<warehouse UUID>",
    "quantity": 3,
    "unit_cost": "200.00",
    "amount": "600.00",
    "reference": "STOCK-OPEN"
  }
]
```

These are opening balances, not legal tax invoices. The workflow creates no fake invoices or supplier bills. It validates active same-company source identities and exact equality between schedule totals and the configured GL AR debit, AP credit and inventory debit. The existing GL-only intake rejects nonzero control balances when no corresponding detail exists. It also blocks using superseded legacy control accounts instead of configured controls.

Opening intake and operation are company-wide. Opening inventory requires an active company-wide warehouse, whole quantities and the existing catalog standard cost. Products/warehouses with prior inventory movements or on-hand stock cannot receive opening quantities. Quantities are inserted atomically when the independently reviewed opening record posts; the existing native journal is the only opening GL journal. Replay creates neither additional stock nor another journal. Opening detail and settlement evidence are immutable.

Review and posting retain the existing contracts `approve_opening_journal` and `post_opening_journal`. A distinct reviewer is mandatory. All original server amount, journal balancing, posting account, transaction, date-lock, company and audit controls remain in effect.

`settle_financial_opening(p_company,p_item,p_bank_account,p_amount,p_date,p_reference,p_request)` settles a positive customer or supplier opening item through a configured company-wide bank account. A customer receipt debits bank and credits AR; a supplier payment debits AP and credits bank. Settlement dates cannot precede the opening date. Source row locks and request identities prevent over-allocation and duplicate posting. The opening supplier approver cannot execute its payment.

`opening_balance_aging(p_company,p_as_of,p_kind DEFAULT NULL,p_entity DEFAULT NULL)` exposes opening customer/supplier balances with their own `item_id`, without pretending they are ordinary invoice IDs. Existing customer and supplier statements include opening and settlement events with recalculated running balances. The reconciliation APIs include those opening balances in their AR/AP controls. Native inventory and bank values remain independently derived. `financial_workspace` adds `opening_records` and `opening_items` for review and settlement interfaces.

CSV remains the supported GL import. The schedule API accepts structured JSON as above. The UI can validate/import that supported format; this change does not claim Excel parsing or add a spreadsheet dependency. Historical cancellation/refund reconstruction remains limited by the existing source history; an absence of immutable historical state is not evidence of a known historical balance.

The migration also closes two independently reviewed accounting gaps:

- A unique bank-fee source identity survives unmatching. Posting the same statement line with a different request cannot create another expense/bank journal. A source match may be reviewed and restored against its original journal.
- Positive nonrecoverable input VAT is rejected before supplier posting can commit. The catalog standard-cost model cannot silently capitalize VAT while leaving the physical valuation at net cost. A future capitalization or expense policy requires accountant approval. The rejection rolls back stock, movements, journal and command identity.

## Verified isolated acceptance

```powershell
node database/tests/financial-opening-schedules.mjs
$env:AI_LOCAL_PREVIEW='true'
$env:ERPX_QA_POSTGRES_DEPENDENCIES='<local embedded-postgres and pg modules directory>'
node database/tests/financial-opening-schedules.mjs --native
```

Both runs passed nine test groups. Native PostgreSQL additionally used separate concurrent connections against one opening balance: one allocation succeeded and the competing excess allocation was rejected. The test proves matching AR/AP/stock schedules, independent review, stock/journal replay, partial settlements and statements, all four reconciliations at zero, fee source uniqueness after unmatch, and complete rollback of unsupported VAT posting. It creates a new isolated native cluster, accepts no database URL, uses synthetic SQL identities, and explicitly does not claim real GoTrue/Auth acceptance.

The earlier mandatory seven-transaction test remains independent: `node database/tests/financial-sprint-two-b.mjs` passes 18 groups with migration `10005` included. Its pre-close bank balance is 10,125 and trial balance is 12,450 each side. The legacy `financial-sprint1.mjs` scenario still passes. All hosted systems and the original dirty working tree are unchanged by these tests.
