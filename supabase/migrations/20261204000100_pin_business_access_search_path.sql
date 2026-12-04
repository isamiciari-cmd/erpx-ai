BEGIN;

-- The reviewed implementations use schema-qualified application relations and
-- routines. PostgreSQL built-ins remain available through pg_catalog.
ALTER FUNCTION public.business_can_access(uuid, text, boolean) SET search_path = '';

COMMIT;
