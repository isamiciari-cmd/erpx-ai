# Edge integration quota experiment

The SQL files in this directory are staged rollout steps for review. Apply them
individually after approval. The test uses a local database and stubbed providers.
The Edge functions retain the user JWT for company data. Only the quota RPC (and
existing ZATCA audit operations) uses the server credential. The new RPC accepts
the verified session subject from the Edge function and resolves current access
in PostgreSQL. The `service_role` credential is trusted, so other backend code
holding it could also call this RPC. It must stay on trusted servers.

## Rollout

1. Apply `01_add_edge_quota.sql`. Leave the current RPC callable during this
   stage. Both entry points share the usage table, counters and advisory locks.
2. Deploy AI and ZATCA with the shared quota helper. Verify each independently
   with synthetic accounts before retiring the older entry point.
3. After both new versions are serving and older instances have drained, apply
   `02_revoke_client_quota.sql`. Verify the old RPC is denied to clients, the
   new RPC accepts only the trusted database role, and both functions still work.

## Rollback

1. If step 3 ran, restore `GRANT EXECUTE ON FUNCTION
   public.consume_integration_quota(text) TO authenticated` before rolling back
   either Edge function.
2. Roll back the affected Edge function to its previous version. Leave the new
   RPC in place while either function still uses it.
3. Once both older versions are confirmed, the new RPC can be dropped separately.
   Keep the usage table and existing counters throughout.

## Hosted rollout record (2026-11-30)

For project `svxmlejmhlocsjjtftxd`, Supabase recorded step 1 as
`20261130131901` (`edge_quota_01_add_edge_quota`). AI version 10 and ZATCA
version 3 were deployed from the previously published versions with only
the quota change. Step 3 remains pending. The old RPC still grants
`EXECUTE` to `authenticated`, and the hosted Advisor warning count remains 18.
