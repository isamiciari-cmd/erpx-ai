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
