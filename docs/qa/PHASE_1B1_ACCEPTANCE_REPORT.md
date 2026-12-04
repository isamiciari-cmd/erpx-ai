# Phase 1B.1 acceptance record

Commercial Release V1.0 remains on hold. Phase 1C tickets are ready for review. Phase 1C implementation is outside this candidate.

## Release engineering and regression

| Evidence | Outcome |
|---|---|
| Approved baseline | `c1ead9763b9d68d0aaa95fc02af4213e81ecf132`, one commit ahead and zero behind `origin/main` at `782bddf52ac080ddae66d88bc034723247d90c50` at first push. Dedicated development branch. Original worktree preserved. |
| GitHub Actions | Baseline push passed both `validate` and `dependency-audit`. The baseline workflow uses read-only repository permissions and has no deployment steps. [Baseline run](https://github.com/isamiciari-cmd/erpx-ai/actions/runs/47368584466) · [Candidate branch runs](https://github.com/isamiciari-cmd/erpx-ai/actions/workflows/validate.yml?query=branch%3Aphase1%2Fcommercial-foundation) |
| Local application | `pnpm.cmd run typecheck`, `pnpm.cmd test` (354), `node.exe --test scripts/release-environment.test.mjs database/build-migrations.test.mjs`, `pnpm.cmd run build` and `node.exe scripts/check-deployment-safety.mjs` passed. Artifact scan covered 82 files. |
| Local database | `transactions.mjs` 24, `business-workflows.mjs` 9, `role-security.mjs` 15 and `security-parity.mjs` 17 passed (65 total). Canonical migration check and `phase1-release-boundaries.mjs` passed. Candidate replay verified 45/45 RLS. |
| Preserved original worktree | Re-ran all four suites successfully with 73 checks. See the exact difference below. |
| Independent PostgreSQL concurrency | Two active checkout backends, one success and one stock rejection, one sale/payment/movement/journal, stock 0. |
| Local Chromium | `redesign-acceptance.mjs --quick` 60/60 route checks and 21/21 interactions, no unknown requests, unexpected writes or page errors. `--document-printing` 1/1 and `security-smoke.mjs` 9/9. The browser business scenarios use intercepted synthetic responses. |
| Embedded archive | Rerun restored 5,326,454 bytes and verified balances and replay in 1.84 s. 10 units, one movement, one journal, net 0.00. |
| Native PostgreSQL and PostgREST | `phase1-postgrest.mjs` passed on PostgreSQL 18.4 and PostgREST 16.6. Two companies, 16 synthetic JWT sessions, 160 authenticated CRUD probes on two tables and four anonymous/expired-token probes. Auth identity was stubbed in SQL. |
| Native cold-copy restore | Copied the stopped PostgreSQL cluster and booted a separate directory. Restore and verification took 7.60 s, preserving 16 identity rows, four business reference rows, grants and RLS. Storage objects and actual Auth dependencies were outside this test. |

For the eight-check delta, the original suite has one extra checkout EXECUTE-revocation case and one extra foreign-role permission case. Security parity adds six cases covering trusted notification insertion, Advisor grants, DDL event triggers, pinned date/item-code triggers, suspended settings updates and the logo dependency move. It also replaces the original logo policy test with a test after the helper move, with no net count change. These tests use the preserved migration proposals. The candidate legacy-stub test deliberately preserves EXECUTE and removes definer semantics. [Phase 1A/B report](PHASE_1AB_TEST_REPORT.md)

For native replay set `AI_LOCAL_PREVIEW=true`, `ERPX_QA_POSTGRES_DEPENDENCIES` to the local directory containing `embedded-postgres` and `pg`, and `ERPX_QA_POSTGREST_BINARY` to the PostgREST executable. On Windows add its PostgreSQL runtime DLL directory to PATH. Run `node.exe database/tests/phase1-postgrest.mjs`. Both services bind to loopback and the test creates its own database and random credentials. Synthetic data directories are ignored under `.tmp/receipt-postgres`.

## Release decision

Workflow coverage stays **6/36 (16.7%)**. Required closure includes exact hosted-equivalent isolation across tables and RPCs, storage object and Auth flows, end-to-end Edge and browser tests with that stack, approved RPO/RTO with full artifact recovery, accountant onboarding reconciliation, branch devices and applicable ZATCA. Entitlement and any Auth, hosted migration, provider, or production deployment changes require owner approval. [Parity](../infrastructure/MIGRATION_PARITY_REPORT.md) · [Auth](../security/AUTH_SECURITY_REVIEW.md) · [Financial backlog](../roadmap/PHASE_1C_FINANCIAL_BACKLOG.md)
