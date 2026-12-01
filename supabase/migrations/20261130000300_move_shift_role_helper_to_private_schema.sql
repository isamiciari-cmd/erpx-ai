BEGIN;

DO $migration$
DECLARE
  wrapper regprocedure;
  definition text;
BEGIN
  -- The hosted role helper is absent on a canonical fresh install.
  IF to_regprocedure('public.has_role(uuid,text)') IS NULL THEN
    RETURN;
  END IF;

  ALTER FUNCTION public.has_role(uuid, text) SET SCHEMA erpx_private;

  -- Policy expressions follow the function OID. SQL bodies stored as text
  -- must use the new qualified name, while their public signatures remain.
  FOR wrapper IN
    SELECT oid FROM pg_catalog.pg_proc
    WHERE oid IN (
      to_regprocedure('public.is_owner(uuid)'),
      to_regprocedure('public.is_developer(uuid)')
    )
  LOOP
    definition := pg_get_functiondef(wrapper);
    IF strpos(definition, 'public.has_role(') = 0 THEN
      RAISE EXCEPTION 'Unreviewed role helper reference in %', wrapper;
    END IF;
    EXECUTE replace(definition, 'public.has_role(', 'erpx_private.has_role(');
  END LOOP;
END;
$migration$;

COMMIT;
