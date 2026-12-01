BEGIN;

DO $migration$
DECLARE
  legacy_checkout regprocedure :=
    to_regprocedure('public.complete_pos_sale(uuid,uuid,uuid,uuid,text,jsonb,uuid,numeric,text)');
BEGIN
  IF legacy_checkout IS NOT NULL THEN
    -- Only retire the reviewed compatibility stub, which cannot complete sales.
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc
      WHERE oid = legacy_checkout
        AND btrim(prosrc, E' \t\r\n') = $stub$BEGIN RAISE EXCEPTION 'Use checkout with a stable idempotency key; update the application before completing a sale' USING ERRCODE='22023'; END$stub$
    ) THEN
      RAISE EXCEPTION 'Legacy checkout definition differs from the reviewed rejection stub';
    END IF;

    REVOKE EXECUTE ON FUNCTION public.complete_pos_sale(uuid,uuid,uuid,uuid,text,jsonb,uuid,numeric,text)
      FROM authenticated;
  END IF;
END;
$migration$;

COMMIT;
