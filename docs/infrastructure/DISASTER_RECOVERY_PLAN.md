# Disaster recovery and rollback

## Proposed service targets

For the one-branch assisted release propose **RPO 1 hour** and **RTO 4 hours**. These are planning targets. Obtain owner sign-off, confirm plan and backup frequency, and run a timed staging drill with representative data and secure handling before advertising them.

## Backup and restore

1. Inventory the approved project, backup entitlement, encrypted database snapshots, database/Auth identity strategy and separate Storage object exports. Record backup timestamp, release commit, migration history and checksum. Keep immutable, access-logged copies under approved custody.
2. Use the repository's [protected backup tooling](../../database/inspection/backup-live.py) and [isolated clone tool](../../database/inspection/clone-live.mjs) only with a separately approved protected archive. The PostgreSQL snapshot does not establish restoration of Storage binaries, Auth providers, signing devices, DNS or secrets.
3. Restore to a disposable isolated environment and verify the project identity before any writes. Recreate Storage bucket policy metadata first, restore from the separate object inventory with checksum and object-count checks, and verify anonymous and cross-tenant denial. Re-enter secrets from the approved vault, issue fresh test access, and replay a synthetic accounting journey.
4. Compare migration history and role grants, then reconcile stock, receivables, cash and balanced journals against signed totals. Record elapsed time and snapshot age, owner, failures and rollback decision. Keep the restored project private until sign-off.

The Phase 1 local regression takes an archive from a synthetic canonical PGlite database, opens a second isolated PostgreSQL engine, and checks stock, movement, journal balance, tenant authorization and idempotent replay. It exercises a local database restore, with hosted database and Storage recovery pending.

## Incident and rollout recovery

- Assign an incident owner. Restrict new writes through approved operational controls, preserve evidence and establish the last known good release and data checkpoint.
- Restore the previous approved Vercel release only after verifying compatibility with the active schema. Use the prior artifact manifest and existing production verifier. For an Edge rollback after grant changes, restore any required compatibility grants first using reviewed SQL and explicit approval.
- Prefer an additive forward fix for database drift. If data recovery is required, restore in isolation and reconcile any transactions after the backup timestamp before an owner-approved cutover. Preserving production data is mandatory.
- Document timeline, reconciliation variances, operator approval, and customer communications. Reopen traffic only after business and security gates pass.

# Native PostgreSQL cold-copy drill

Phase 1B.1 stopped a synthetic PostgreSQL 18.4 cluster, copied its data directory to an unused backup path, restored that copy to a second directory and booted it. Restore and verification took 7.60 s, including checking 16 synthetic identities, four reference rows, RLS and the client SELECT grant. The source was quiescent so there was no observed synthetic data loss in the checked scope. This neither measures production RPO nor substitutes for a logical or provider backup, PITR, object restoration or a signed recovery objective. [Execution record](../qa/PHASE_1B1_ACCEPTANCE_REPORT.md)

## Sprint 2B full local drill — status 2026-12-06 Asia/Riyadh

**The 34-migration pre-close drill and the separate final 35-migration post-close drill both passed.** The earlier restore completed in **9.95 seconds**; the final restore in **14.999 seconds**, each with 112 table-content fingerprints, two sequences, Auth hashes, Storage metadata and physical files matched. Earlier attempts exposed ACL ordering/default-owner representation and equivalent varchar-array-to-text deparsing; the accepted verifier narrowly proves semantic equality for those representations. Raw catalog/security hashes differ and are not described as identical. Each checkpoint has a separate passed seven-check actual application report; the earlier proof is not reused as evidence for later closing facts.

The source project remained healthy and its seven-transaction financial proof was unchanged by recovery: bank 10,125 SAR, pre-close trial balance 12,450 each side, and zero AR/AP/inventory/bank reconciliation differences. The subsequent authorized local annual-close phase transferred retained profit 975 and locked the year, preserving those original seven sources. No source database replacement, hosted operation or production cutover occurs in this drill.

### Exact isolated targets and backup

Run from `C:\Users\LENOVO\erpx-ai\.tmp\phase1-integrated`. The source is `erpx-ai-sprint2b-20261205` on API/DB ports 56321/56322. Recovery uses project `erpx-ai-sprint2b-dr-20261205`, workdir `.tmp/recovery-target`, network `erpx-sprint2b-dr-20261205` and API/DB ports 57321/57322. The worktree, container labels, local-engine endpoint, loopback bindings and private synthetic marker are validated independently before any restore.

The public backup manifest `.tmp/infrastructure/recovery/backup-manifest.json` records:

| Captured item                  | Verified backup fact                                                                                                                                                                   |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Snapshot time                  | 2026-12-05T19:26:39.402326Z; 22:26:39 Asia/Riyadh                                                                                                                                      |
| Full PostgreSQL custom archive | **1,290,559 bytes**                                                                                                                                                                    |
| Database SHA-256               | `2911b00df5c397619d4b11a61922928193231d236f883426e43ff7625e5af0a3`                                                                                                                     |
| Storage archive                | 1,099 bytes; four actual physical files inventoried                                                                                                                                    |
| Storage SHA-256                | `fa12ebe3d93ebe652a4b0e1252e7f9c84d45ccdbfd9cfebdb8f9af5d4e500abf`                                                                                                                     |
| Data fingerprints              | 112 tables; two sequences captured separately                                                                                                                                          |
| Included scope                 | Public business data, synthetic Auth users/password hashes, Storage metadata and bytes, migrations, private schemas, constraints, RLS, grants and financial source/idempotency records |
| Global role passwords          | **Not copied**; recovery retains its own locally bootstrapped service-role credentials                                                                                                 |

Archives and full fingerprints are ignored, access-restricted local artifacts. Auth hashes and signing-sensitive records are confidential even when synthetic; do not print, email or commit the archives. The manifest contains safe counts/hashes, not credentials. PostgreSQL-owned service roles must exist compatibly in the freshly initialized target; a database dump is not a global-role-password export.

### Reproducible commands and ordering

Commands below are operator actions, not a claim that pending steps passed. Retain the existing protected backup; the script refuses to overwrite an existing archive or manifest.

```powershell
Set-Location 'C:\Users\LENOVO\erpx-ai\.tmp\phase1-integrated'
python scripts/local/disaster-recovery.py plan
node scripts/local-recovery-acceptance.mjs --plan
node scripts/local-recovery-acceptance.mjs --prepare-storage --config .tmp/infrastructure/local-runtime.private.json
python scripts/local/disaster-recovery.py prepare
python scripts/local/disaster-recovery.py start
node scripts/local/repair-local-containers.mjs --recovery
```

If the owned recovery-container plan requires loopback/socket repair:

```powershell
node scripts/local/repair-local-containers.mjs --recovery --apply
python scripts/local/disaster-recovery.py status
```

The target must be fresh: zero Auth users, companies and Storage objects. If a clean migration replay is required before restoring, `python scripts/local/disaster-recovery.py replay` validates those conditions and resets only the pinned disposable recovery target. Never replay/reset the main source after acceptance fixtures exist.

Once actual local Auth/Storage/Edge and financial reports pass, create the backup once, then restore only the fresh recovery target:

```powershell
python scripts/local/disaster-recovery.py backup
python scripts/local/disaster-recovery.py restore
```

The backup briefly stops owned source services to quiesce Auth/API/Storage writes, captures full database/byte fingerprints, checks they did not change and restarts those services. The database itself is not replaced. The database command is effectively `pg_dump -U supabase_admin -d postgres --format=custom --create` inside the owned source DB container. Storage bytes are archived from the exact owned `/mnt` volume through `--volumes-from <owned-storage-container>:ro`, without a network.

Restore stops owned recovery services, terminates only connections to the recovery database, and executes `pg_restore -U supabase_admin -d template1 --create --clean --if-exists --exit-on-error` inside the pinned target container. It restores Storage into the existing owned target volume, verifies every physical file hash and compares database row/sequence/security/catalog fingerprints. The restored marker's source provenance is checked before changing that one target marker to the recovery identity. The source is never the restore destination.

After a failed attempt, do not remove guards, delete archives or use a general database reset to force progress. The explicit `retry-restore` command is restricted to the prior owned synthetic recovery attempt, with source/target marker provenance and exact existing backup table-content equality. It is for the recovery operator after reviewing the failed attempt, not a general overwrite switch.

### Security equality and application acceptance

Raw fingerprints cover schema owners/ACLs, relation ownership and RLS flags, policy roles/expressions, constraints, triggers, routine definitions/owners/grants, default privileges, sequences and migration history across application/Auth/Storage/private schemas. Restore can emit a different textual ACL order or an implicit versus explicit owner default while effective access remains identical. PostgreSQL can also distribute an equivalent text cast across a varchar literal array during dump/reparse.

Any accepted normalization must be limited to those proven representations and tested against negative privilege/policy changes. It must preserve grant options, grantors/grantees, role scope, owners, RLS, literals, function and trigger definitions. A redacted public-schema catalog or matching row count alone cannot authorize a security difference. Record both raw-hash differences and the reason for any proven semantic equality; do not relabel raw hashes as identical.

After database, byte and security acceptance succeeds, verify the restored application using the recovery API and original sealed synthetic fixture:

```powershell
node scripts/local-recovery-acceptance.mjs --run --config .tmp/infrastructure/recovery/local-runtime.private.json
```

This must prove actual restored original-password GoTrue login/company membership, private object bytes and SHA-256, signed URL downloads and anonymous/foreign-company rejection. It writes `recovery/application-report.json` with the source/target and matching company/fixture identity. The database-only `recovery-report.json` can explicitly say `applicationVerification: pending_real_login_storage_and_replay`; it is not sufficient application evidence.

The prepared annual-close runner stays locked until matching passed financial, real browser, database/byte recovery **and restored-application** reports exist. The browser may use a separate synthetic company, but must explicitly identify the preserved original financial source company. Annual closing independently rereads the original seven sources and 12,450 pre-close trial balance before using native financial RPCs.

The accepted database report is `.tmp/infrastructure/recovery/recovery-report.json`, restored at **2026-12-06T13:37:33.829491Z**, `passed:true`, with 9.95 seconds for database and bytes. It independently reports matching effective privileges and unredacted constraints/policies. Comparison covers schema access, owners/default grants, 168 policies, 517 constraints, 133 functions and 43 triggers; it retains the individually normalized definition list instead of discarding mismatches broadly.

The later `.tmp/infrastructure/recovery/application-report.json`, `passed:true`, finished at **2026-12-06T13:44:23.386Z** and identifies the original company/fixture. Its seven actual checks prove three original-password GoTrue identities/memberships; private Storage bytes/SHA-256 and signed URLs; anonymous/foreign-company rejection; native workspace/reconciliation/stock ten; and replay of the exact original opening request with unchanged journal count/hash and stock. The database-stage `applicationVerification:pending_real_login_storage_and_replay` label does not replace this later affirmative application report. The owner's measured whole application command was 3.12 seconds; report timestamps cover its narrower recorded check span.

Actual UI acceptance then passed the seven financial operations in a separate synthetic company, with the original unchanged. The subsequent real GoTrue annual-close report passed with one closing source/audit, retained credit 975, period lock and replay. Its post-close trial balance is 12,425 each side; the preserved pre-close checkpoint remains 12,450. The required **new post-close backup and restore proof passed on 2026-12-07**, separately from the protected earlier backup, as follows.

### Final post-close recovery — 35 migrations, 2026-12-07

Artifacts are under `.tmp/infrastructure/recovery/final/`. `backup-manifest.json` captures **1,564,075 database bytes**, **1,099 Storage archive bytes**, **four files**, **112 tables** and **two sequences** at **2026-12-07T15:05:03.810116Z**. `recovery-report.json` records `passed:true`, restore time **14.999 seconds**, restored at **15:07:49.242804Z**, matching Auth/Storage/data/effective-security facts, and no global-role password copy. The original Storage archive bytes were independently verified and reused because their four-file fingerprint had not changed; no new object bytes were invented.

The final `application-report.json` (`erpx_local_final_recovery_application_v1`) passed **7/7 actual checks**, finishing **15:12:09.104Z**. Three original passwords worked with real GoTrue and trusted memberships. Original private content remained 77/77 bytes with matching SHA-256; signed URLs and anonymous/foreign-company rejection passed. Native workspace plus independent SQL found **35 migrations**, retained credit **975**, year locked, trial balance **12,425** each side, stock ten and all four reconciliations zero. Replaying the existing annual-close request with its exact original key/version left **eight journals**, one closing source/audit, and journal/stock/source hashes unchanged. The application made no new financial request, financial SQL write, business write, credential reset or hosted/provider call.

The final database report's stage-local `applicationVerification:pending_real_login_storage_and_replay` is followed by this independent passed application report; it is not silently relabeled. A failed application attempt is retained beside the later success. Final clean replay and the real suspended-company settings 42501 guard also passed before capture. These are local measured results, not achieved production RPO/RTO, release approval or accountant acceptance; the proposed production objectives above remain unsigned planning targets.
