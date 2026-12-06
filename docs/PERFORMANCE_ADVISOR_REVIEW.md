# Performance Advisor review

On 2026-12-01, the hosted Performance Advisor returned 98 WARN and 126 INFO
for ERPX-AI project svxmlejmhlocsjjtftxd. All hosted operations in this review
were read-only. See PERFORMANCE_ADVISOR_BASELINE.csv for every key, rule,
table, applicable role and operation, and disposition. The previously
published invoices and products overlap fixes are absent from this baseline.

| Rule | Severity | Hosted baseline | Matched warnings removed locally | Hosted warnings still open by key |
| --- | --- | ---: | ---: | ---: |
| multiple_permissive_policies | WARN | 77 | 55 | 22 |
| auth_rls_initplan | WARN | 21 | 0 | 21 |
| unindexed_foreign_keys | INFO | 63 | 0 | |
| unused_index | INFO | 63 | 0 | |

The 55 matched warnings are the five SELECT database-role entries for
attendance, branches, customers, departments, employees, inventory,
product_categories, purchase_orders, sales_orders, suppliers and warehouses.
On the hosted-policy reproduction, upstream Splinter reported 55 before and
zero after on these tables, with the same 55 keys restored after rollback.
The 43 open WARN count is the difference against the hosted baseline.
It is not a hosted post-deployment Advisor result.

Across the public relations in the local schema, the two Splinter rules
reported 113 to 58 overlaps and 15 to 15 auth InitPlan warnings. That
schema replays hosted policies for the eleven target tables and has
canonical definitions elsewhere, so its absolute counts differ from hosted.

## Scope and evidence

On these tables the published write policy was an ALL policy whose SELECT
condition was the existing read expression AND a module permission. The same
PUBLIC audience applies to both. The migration keeps SELECT, realizes the
previous implicit WITH CHECK on INSERT and UPDATE, preserves the previous
USING expression for UPDATE and DELETE, and leaves ACLs and restrictive
policies untouched. In particular, the hosted inventory table gives the client
a read grant and keeps writes behind the existing server paths.

The local test uses a PostgreSQL engine through PGlite, the canonical schema,
the reviewed policies and effective CRUD grants, and sixteen authenticated
identities across two synthetic companies. It compares returned IDs and
CRUD outcomes for administrators, HR, cashier, sales, inventory, purchasing,
accounting and viewer roles. The test measures anonymous denial and
cross-company access. It also tests the fresh-schema migration path and
rolls back the changes. The fixture does not mirror hosted database role
inheritance itself. It replays resulting effective grants and compares the
local ACL and RLS state before and after.

Seven warmed SQL executions per case on the same fixture produced median
execution times of 0.082 to 0.072 ms for branch lookup, 1.702 to 1.448 ms for
listing 502 customers in the company, and 0.239 to 0.200 ms for warehouse
inventory lookup. These measure SQL only and do not establish an end-to-end
speedup. Separate local role-security, transaction and security-parity suites
passed 16, 25 and 23 checks respectively, covering authorization, checkout,
invoice and receipt workflows. A local Chromium login-to-dashboard journey
also passed against synthetic HTTP responses. It measured 86 ms for auth,
200 ms for access loading, and 868 ms from navigation to the dashboard
indicator. This browser check did not exercise PostgreSQL policies. The
regular browser security suite passed its production fail-closed check but
timed out when opening the development page in Vite on Windows.

The remaining overlaps involve legacy expenses/payroll, users, the private
logo helper, parent/child policy pairs, shifts, or held sales. These need a
separate hosted-equivalent fixture, role parity or performance evidence as
specified by key in the baseline. The held-order browser test previously
measured resume at 60.48 to 68.82 ms, with inconsistent list SQL results.
The inventory-movement policy already runs its company lookup once and the
5,000-row fixture measured 1.395 to 1.309 ms without a confirmed wide client
workload. Login role and permission RPCs are security definers, so direct
user_roles policy changes do not have a demonstrated benefit on that path.
The other initplan findings remain open per the baseline. No INFO entry
was used to justify an index change.

## Reproduction and rollback

Run the regression with the upstream Splinter SQL as an optional argument.

```powershell
npm install --prefix database/tests --no-audit --no-fund
node.exe database/tests/performance-advisor-policies.mjs path/to/splinter.sql
```

Use database/inspection/performance-advisor-company-write-rollback.sql only
for the reviewed eleven-table deployment. Verify that all eleven tables have
the three replacement policies first. The script restores their published
ALL policies in one transaction. Compare policy definitions and ACLs, rerun
the matrix and verify that the original linter keys return. The regression
already exercised this rollback locally.
