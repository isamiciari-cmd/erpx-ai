BEGIN;
REVOKE EXECUTE ON FUNCTION public.consume_integration_quota(text) FROM authenticated;
COMMIT;
