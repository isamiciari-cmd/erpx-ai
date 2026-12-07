# Financial period controls

Company-wide finance operators with period permission can create non-overlapping date ranges and lock or reopen an existing exact range with a reason. Reasons are kept in the native audit log. Monthly and quarterly ranges are entered as dates. Existing businesses without a configured range keep their existing date behavior.

Journal headers and inventory movements check the same per-company advisory lock. Posting uses a shared lock and period changes use an exclusive lock. The check runs in the caller's transaction, using READ COMMITTED, so a locked journal rejects the related financial side effects. New financial command paths must use native journal or inventory transactions to inherit enforcement.

Inventory movement dates are interpreted in UTC, consistent with the tested checkout environment. Confirm local business-day cutoff and fiscal calendar policy before production. Fiscal-year configuration and full workflow coverage remain open.
