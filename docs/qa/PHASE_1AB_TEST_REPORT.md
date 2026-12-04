# Phase 1A/B execution report

Candidate branch `phase1/commercial-foundation`, based on `782bddf52ac080ddae66d88bc034723247d90c50`. Execution on Windows used isolated synthetic data. The original checkout had a different set of tests and is listed separately.

| Command | Environment and result |
|---|---|
| `pnpm.cmd install --frozen-lockfile` and `npm.cmd ci --prefix database/tests --no-audit --no-fund` | Candidate worktree. Both succeeded. |
| `pnpm.cmd run typecheck`, `pnpm.cmd test` | Candidate. TypeScript passed and 354 tests passed across 36 files. |
| `node.exe --test scripts/release-environment.test.mjs` | Candidate. 2 passed. |
| `pnpm.cmd run build` and `node.exe scripts/check-deployment-safety.mjs` | Candidate. Build passed. Pattern scan found no findings across 82 files, 19,108,047 bytes. Rollup reported two dependency annotation warnings. This scan cannot establish absence of all secrets. |
| `pnpm.cmd audit --prod --audit-level high` | Candidate. Passed the high threshold. One moderate i18next advisory remained. [GHSA-6jcc-5g8w-32mx](https://github.com/advisories/GHSA-6jcc-5g8w-32mx) |
| `node.exe database/build-migrations.mjs --check` | Candidate. Both generated migrations matched their source. |
| `node.exe database/tests/transactions.mjs`, `node.exe database/tests/business-workflows.mjs`, `node.exe database/tests/role-security.mjs`, `node.exe database/tests/security-parity.mjs` | Candidate embedded PostgreSQL. 24 + 9 + 15 + 17 = 65 passed. Separate rerun in the preserved checkout passed 25 + 9 + 16 + 23 = 73. The eight additional assertions in that checkout are not part of this candidate's test count. |
| `node.exe database/tests/phase1-release-boundaries.mjs` | Candidate embedded PostgreSQL. 45 public tables with RLS enabled. Two-company reference-table isolation, legacy checkout error and grants, stock receipt and replay after isolated restore passed. Archive 5,327,297 bytes, restore and evidence check 2.23 s, 10 units, one movement, one journal with net 0.00. |
| Two concurrent checkout calls on independent PostgreSQL backends | Candidate migrations and synthetic fixture. Two attempts, one success, one rejection, stock 0, one payment, one movement and one journal. |
| `node.exe scripts/redesign-acceptance.mjs --quick` | Chromium, synthetic HTTP responses. 60/60 routes, 21/21 interactions, 40 captures, zero intercepted unknown requests, unexpected writes and page errors. |
| `node.exe scripts/redesign-acceptance.mjs --document-printing` | Chromium, synthetic HTTP responses. 1/1 interaction, zero intercepted unknown requests, unexpected writes and page errors. |
| `node.exe scripts/security-smoke.mjs` | Chromium. 9/9, including production fail-closed, stale session, privilege change and suspended user. |

The candidate transaction suites include a full synthetic opening-shift, stock receipt, cash sale, standalone invoice and instalments, reconciliation and closing-shift journey. The browser harness covers Arabic RTL and English LTR, printing and reprinting with intercepted requests. Physical printer/scanner acceptance remains open. The separately preserved checkout also passed isolated internal-grants, assistant receipt concurrency and ZATCA issuance/clearance-response regression scripts. Those runs provide regression evidence for that checkout only.

The Phase 0 verified workflow count stays **6/36 (16.7%)**. These local checks add evidence to the audited workflows and identify release blockers. Hosted parity, full per-role coverage across the 53 hosted relations, real isolated Auth/PostgREST and Storage behavior, staging CI, owner sign-off and field acceptance must still be established. See the [release baseline](../releases/RELEASE_BASELINE.md), [parity review](../infrastructure/MIGRATION_PARITY_REPORT.md) and [tenant isolation report](../security/TENANT_ISOLATION_TEST_REPORT.md).
