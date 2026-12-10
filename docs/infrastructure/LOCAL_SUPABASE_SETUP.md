# Isolated local Supabase setup

Status checkpoint: **2026-12-07, Asia/Riyadh**. These commands describe the dedicated local integration environment. They do not target the original working tree or a hosted Supabase project. The final **35-migration post-close recovery passed**, with actual application evidence recorded separately in the [recovery plan](DISASTER_RECOVERY_PLAN.md).

## Workspaces and pinned identity

| Purpose                                      | Workspace / identity                                                                      |
| -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Original user workspace — preserve unchanged | `C:\Users\LENOVO\erpx-ai` on `harden/internal-table-grants`                               |
| Financial implementation                     | `C:\Users\LENOVO\erpx-ai\.tmp\phase1-controls`, `phase1/financial-controls`               |
| Environment parity                           | `C:\Users\LENOVO\erpx-ai\.tmp\phase1-parity`, `phase1/environment-parity`                 |
| Actual local integration runtime             | `C:\Users\LENOVO\erpx-ai\.tmp\phase1-integrated`, `phase1/integrated-financial-candidate` |
| Main local project                           | `erpx-ai-sprint2b-20261205`                                                               |
| Main Docker network                          | `erpx-sprint2b-20261205`                                                                  |
| Disposable DR workspace                      | Integration workspace's `.tmp/recovery-target`                                            |
| DR project / network                         | `erpx-ai-sprint2b-dr-20261205` / `erpx-sprint2b-dr-20261205`                              |

Run lifecycle commands from the integration worktree. Its `supabase/config.toml` already exists; do not run `supabase init` over it. The wrappers reject a linked `supabase/.temp/project-ref`, require the local Docker engine, validate the project/ports, and never use hosted `link`, `db push` or `functions deploy` commands.

The main runtime is separate from both the original dirty worktree and the approved commercial candidate. No main merge, production deployment or commercial-candidate replacement is implied by this setup.

## Recorded toolchain and ports

| Component                       | Verified local value                                                                                |
| ------------------------------- | --------------------------------------------------------------------------------------------------- |
| Windows local engine            | Docker Desktop with WSL2; owner-verified Desktop 4.101.0                                            |
| Docker engine / Compose         | 29.10.1 / 5.8.1                                                                                     |
| Required Windows Docker context | `desktop-linux`, endpoint `npipe:////./pipe/dockerDesktopLinuxEngine`                               |
| Supabase CLI                    | 3.5.0; executable discovered locally by the wrapper                                                 |
| Local Supabase PostgreSQL       | 17.12; config pins major version 17                                                                 |
| Node / npm / pnpm               | 24.20.0 / 11.19.0 / 11.24.0                                                                         |
| Python                          | 3.14.7; wrappers use standard-library TOML and subprocess support                                   |
| Edge runtime                    | Deno major 2 configured by the local stack                                                          |
| Host allocation baseline        | 16 logical CPUs; Docker RAM allocation approximately 7.43 GiB; current usage must be measured below |

| Service                                                     | Main loopback endpoint / port          | DR endpoint / port                                          |
| ----------------------------------------------------------- | -------------------------------------- | ----------------------------------------------------------- |
| Auth, PostgREST, Storage, Realtime and Edge through gateway | `http://127.0.0.1:56321`               | `http://127.0.0.1:57321`                                    |
| PostgreSQL                                                  | `127.0.0.1:56322`, database `postgres` | `127.0.0.1:57322`, database `postgres`                      |
| Supabase Studio                                             | `http://127.0.0.1:56323`               | `http://127.0.0.1:57323`                                    |
| Local email testing UI                                      | `http://127.0.0.1:56324`               | `http://127.0.0.1:57324`                                    |
| Analytics                                                   | 56327                                  | 57327                                                       |
| Application Vite port                                       | `http://127.0.0.1:5373`                | 5473 reserved; not a claim that a DR browser app is running |
| Migration shadow DB reservation                             | 56320                                  | 57320                                                       |
| Pooler reservation                                          | 56329; pooler disabled                 | 57329; pooler disabled                                      |
| Edge debugger reservation                                   | 8283                                   | 8383                                                        |

Database, gateway and auxiliary exposed ports must bind to `127.0.0.1`. Realtime/REST/Auth/Storage/Edge are accessed through the gateway, not by publishing their internal container ports. The Data API exposes `public` and `graphql_public`; `erpx_private` and marker schemas are not exposed.

## Start and configure the existing integration stack

```powershell
Set-Location 'C:\Users\LENOVO\erpx-ai\.tmp\phase1-integrated'
python scripts/local/supabase-runtime.py plan
python scripts/local/supabase-runtime.py start
node scripts/local/repair-local-containers.mjs
```

The last command is a read-only repair plan. If it reports non-loopback bindings or the reviewed Vector socket issue, apply the scoped repair:

```powershell
node scripts/local/repair-local-containers.mjs --apply
python scripts/local/supabase-runtime.py status
python scripts/local/supabase-runtime.py mark
```

The repair validates project and worktree labels before recreating only owned containers, retains their volumes and configuration, and rolls back the original container if replacement fails. The Vector adjustment uses the local Unix socket through a read-only mount; it does not expose a TCP Docker daemon.

`status` captures only the local CLI's credentials into owner-restricted ignored files and writes dedicated `.env.local` and `.env.server.local` in the integration worktree. The environment names are `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_DEMO_MODE`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `DATABASE_URL`. No values belong in reports or Git. Server configuration explicitly disables paid AI/provider activation. Existing hosted credentials are not reused.

`mark` creates/verifies the private local identity `project_id=erpx-ai-sprint2b-20261205`, `synthetic_only=true`. Mutation-capable test runners independently verify that marker, owned Docker labels and the exact loopback origin before using the runtime.

The wrapper sanitizes inherited hosted/provider variables and logs, sets the local Docker context and writes UTF-8 output. An early Windows console-encoding failure did not establish a failed database startup; container health and actual API results are the authoritative evidence.

## Migration replay and application

The first financial/browser/annual-close checkpoint used **34 migrations** through `20261205010006`. The additional reviewed `20261205010007` restores two demonstrated security/upgrade guards. Final clean replay of **35 migrations** passed, as did the real Auth suspended-company settings-denial regression and post-close restore/application proof. Migration replay stays enabled; security controls are not disabled for startup. Canonical files are in `supabase/migrations/`; historical SQL is not indiscriminately applied to an existing database.

For an additive local migration after reviewing the target and its marker:

```powershell
python scripts/local/supabase-runtime.py migrate
```

`reset` exists only for a verified disposable synthetic local target. It is not part of routine restart or the commands above; it would erase local fixtures and must not be used after creating acceptance evidence merely to clear an error.

To run the local application using the captured local environment:

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd exec vite --host 127.0.0.1 --port 5373 --strictPort
```

This is a local test runtime, not an approved production deployment artifact. Production must fail closed without real approved configuration, and demo authentication is not used by actual local Auth acceptance.

## Read-only health and resource evidence

```powershell
docker --context desktop-linux ps --filter 'label=com.supabase.cli.project=erpx-ai-sprint2b-20261205' --format '{{.Names}} | {{.Status}} | {{.Ports}}'
docker --context desktop-linux ps -a --filter 'label=com.supabase.cli.project=erpx-ai-sprint2b-20261205'
$erpxLocalContainers = docker --context desktop-linux ps --filter 'label=com.supabase.cli.project=erpx-ai-sprint2b-20261205' --format '{{.Names}}'
docker --context desktop-linux stats --no-stream $erpxLocalContainers
docker --context desktop-linux system df
```

Use the explicit context or the wrappers. An unrelated shell's default Docker context is not evidence of the runtime's configured context. Sample CPU/RAM/disk at the time of the report; allocation and earlier measurements are not current consumption figures. The owner will attach final resource and recovery timings separately.

At this checkpoint the main service stack is healthy and actual local GoTrue/Storage/Edge acceptance passed ten stages. The financial cycle passed real password sessions and native RPCs with bank 10,125 SAR, pre-close trial balance 12,450 each side and four zero reconciliation differences. The application suite passed 382 tests, production compilation passed, and the recorded dependency audit has zero findings after updating `i18next` to 26.3.4. These are checkpoint results, not a substitute for exact-SHA CI or accountant approval.

Reproducible independent SQL suites:

```powershell
node database/tests/financial-sprint1.mjs
node database/tests/financial-sprint-two-b.mjs
node database/tests/financial-opening-schedules.mjs
node database/tests/financial-historical-cutoffs.mjs
node database/tests/historical-coverage-reconciliation.mjs
```

The financial SQL suites report 18, nine and five test groups. Separate native PostgreSQL tests passed 18 and nine groups with concurrent independent connections. The eight-group historical reconciliation runner passed against canonical 34 plus 10007 in disposable PGlite; it recovers eight omitted historical intents and strengthens checkout/settings assertions without running original-tree tests or applying unadopted SQL files. Those SQL identities are explicitly separate from the actual local GoTrue evidence.

Actual runners default to offline plans. Financial credentials remain in a CurrentUser DPAPI-sealed, owner/SYSTEM-only fixture rather than plaintext reports. The [integrated acceptance report](../qa/INTEGRATED_FINANCIAL_ACCEPTANCE.md) records SQL versus real Auth/UI evidence. The separate full UI seven-operation cycle preserved the original scenario; the pre-close DR34 passed in 9.95 seconds; native GoTrue annual closing passed with retained credit 975, year lock and replay. Final DR35 then passed in **14.999 seconds** with **7/7 actual restored-application checks**, the same original passwords, 12,425 post-close trial balance and eight unchanged journals on exact close replay. Development-branch CI passed; the owner's delivery records the final integrated SHA/run. These local results do not grant production or accountant approval.

The current local Auth JWT lifetime is **900 seconds**, avoiding the SDK's 90-second refresh margin during browser access hydration. The earlier actual expiration acceptance used a 90-second token and is retained separately; it proved REST 401 and Auth 403/bad_jwt after real expiry plus the measured margin. Do not describe the current runtime as still using the short test lifetime.

The prepared suspended-company settings guard uses the existing original synthetic company and restores its active status in `finally`. Its default plan reads no runtime/fixture or network state:

```powershell
node scripts/local-settings-guard-acceptance.mjs --plan
node --test scripts/local-settings-guard-acceptance.test.mjs
```

Only the integration owner executes `--run --config .tmp/infrastructure/local-runtime.private.json`, after applying 10007 and verifying matching financial/annual reports. The actual run passed on 2026-12-07: real sealed administrator, 42501 denial, exact synthetic company restored active, no business-field/settings-audit/financial-hash change and eight journals unchanged. Its service-role scope was only temporary synthetic-company status. `local-settings-guard-report.json` supplies this actual proof separately from mock success.
