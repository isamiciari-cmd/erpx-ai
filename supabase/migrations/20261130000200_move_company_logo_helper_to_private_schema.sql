BEGIN;

-- Data API exposes public and graphql_public. Keep this policy helper private.
CREATE SCHEMA erpx_private;
REVOKE ALL ON SCHEMA erpx_private FROM PUBLIC, anon, authenticated;

-- SET SCHEMA preserves the function identity, grants and RLS policy dependency.
ALTER FUNCTION public.can_edit_company_logo(uuid) SET SCHEMA erpx_private;

COMMIT;
