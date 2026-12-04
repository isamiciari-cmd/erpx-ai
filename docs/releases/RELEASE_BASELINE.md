# Phase 1A/1B release baseline

Reviewed 2026-12-04. The GitHub remote is `isamiciari-cmd/erpx-ai`. The isolated branch is `phase1/commercial-foundation` based on fetched `origin/main` at `782bddf52ac080ddae66d88bc034723247d90c50`. The existing checkout started at `acd5d975d052df757e5d4a31a298d1bd6490bc95` and differed by one commit each way. Existing edits and review branches were preserved. The approved Phase 0 documents were copied into the isolated branch.

## Reproducible candidate

Use Node 24.20.0 and pnpm 11.24.0. The application and PostgreSQL test harness have separate lockfiles. TypeScript 5.9.3 is a direct development dependency so a clean installation can resolve `tsc`. The gate adds a Vite production build, frontend artifact/secret pattern inspection, a production dependency audit, frozen npm fixture install, browser interactions and release-boundary tests to existing CI.

```powershell
pnpm.cmd install --frozen-lockfile
npm.cmd ci --prefix database/tests --no-audit --no-fund
pnpm.cmd run typecheck
pnpm.cmd test
node.exe --test scripts/release-environment.test.mjs
pnpm.cmd run build
node.exe scripts/check-deployment-safety.mjs
pnpm.cmd audit --prod --audit-level high
node.exe database/tests/phase1-release-boundaries.mjs
```

Run the remaining commands listed in [test report](../qa/PHASE_1AB_TEST_REPORT.md). Browser fixtures deny unmatched outbound requests. Run a staging or future production candidate through `pnpm.cmd run build:release` with `ERPX_RELEASE_TARGET` and its separately approved `ERPX_RELEASE_PROJECT_REF`. The guard requires the corresponding HTTPS project URL, a public anon or publishable key and disabled demo mode. Anonymous JWT claims are checked against the reference. Publishable key shape cannot prove service-side ownership, which must be verified in approved staging. Do not place a service-role key in a Vite variable.

## Release notes and health verification

This branch contains release checks, patched dependencies, limited SQL hardening and synthetic restore evidence. It does not include a deployment. The existing [release preparation](../../scripts/prepare-production-release.mjs) produces a version/manifest from the selected commit and previous deployment. The [post-release verifier](../../scripts/verify-production-release.mjs) now requires success for both public domains and the configured Vercel alias, plus nonempty hash-verified assets. Follow [deployment instructions](../DEPLOYMENT.md) and [rollback/recovery](../infrastructure/DISASTER_RECOVERY_PLAN.md) only after owner authorization.

The approved implementation SHA `c1ead9763b9d68d0aaa95fc02af4213e81ecf132` was pushed to the dedicated development branch. Both GitHub Actions jobs passed for that SHA. [GitHub Actions](https://github.com/isamiciari-cmd/erpx-ai/actions/runs/47368584466) · [Phase 1B.1 acceptance](../qa/PHASE_1B1_ACCEPTANCE_REPORT.md)
