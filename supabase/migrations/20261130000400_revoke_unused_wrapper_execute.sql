BEGIN;

DO $migration$
DECLARE
  signature text;
BEGIN
  -- These compatibility wrappers can be absent on a fresh install.
  FOREACH signature IN ARRAY ARRAY[
    'public.is_owner(uuid)',
    'public.is_developer(uuid)',
    'public.has_permission(uuid,text)',
    'public.get_current_user_company_id()'
  ] LOOP
    IF to_regprocedure(signature) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', signature);
    END IF;
  END LOOP;
END;
$migration$;

COMMIT;
