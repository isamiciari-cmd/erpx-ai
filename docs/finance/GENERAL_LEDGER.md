# General ledger

The workspace pages through authorized posted journals from Supabase using stable date/ID ordering and calculates report amounts from their native lines in minor units. The display supports date, account, branch and text filters, opening and running balances, and journal details with an audit drawer. The supported export returns the filtered data across UI pages. Branch-restricted accounts see journals attached to their active branch. Historical entries without branch attribution are available to authorized company-wide finance users only.

Use the journal reference to reconcile sales, credit invoices, receipts and goods receipts to source records. Newly posted cash sales, invoices and collections link to the source invoice in the journal drawer. Goods receipts retain their reference and need a stock document link. The export button requires the existing export authorization. Read permissions still determine what a user can obtain from the data API.
