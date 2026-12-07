# Chart of accounts

Company-scoped existing accounts retain their IDs and codes. The chart editor can change display names in Arabic and English, parent, activity and posting status. Non-posting parents summarize descendants. Asset and expense accounts normally carry debit balances. Liabilities, equity and revenue normally carry credit balances. Account codes remain unique within the company. Used codes and types cannot be changed, foreign parents and cycles are rejected, and referenced accounts cannot be deleted.

The Saudi chart selector prefills editable input from `src/domain/finance/saudiAccountTemplate.ts`. It creates no records until the user saves an account. The accountant should review parent groups, reserve the existing ERPX posting account codes, and approve which account to use for control and clearing purposes. A chart belongs to the company and is shared by its authorized branches.
