# Accounts receivable

The existing invoice issuance and transaction-safe single-invoice receipt paths remain in place. The dated aging view reads recognized standalone invoice journals and subtracts completed receipts within the UTC cutoff. The posted journal's branch scope controls visibility. Users can open the underlying invoice. Settlement actions preserve their original request identifiers.

Current cancellation/refund state is used because historical status transitions are not recoverable from this query. Aging excludes POS and unrecognized or cancelled documents. Custom buckets, statements, unallocated receipts, advances, multi-invoice allocation and full historical correction handling remain open.
