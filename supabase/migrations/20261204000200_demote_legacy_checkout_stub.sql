BEGIN;

DO $$
DECLARE
  legacy regprocedure := to_regprocedure('public.complete_pos_sale(uuid,uuid,uuid,uuid,text,jsonb,uuid,numeric,text)');
BEGIN
  IF legacy IS NULL THEN
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT FROM pg_proc
    WHERE oid = legacy
      AND btrim(prosrc, E' \r\n\t') =
        'BEGIN RAISE EXCEPTION ''Use checkout with a stable idempotency key; update the application before completing a sale'' USING ERRCODE=''22023''; END'
  ) THEN
    RAISE EXCEPTION 'Legacy checkout is not the reviewed error-only stub';
  END IF;

  ALTER FUNCTION public.complete_pos_sale(uuid,uuid,uuid,uuid,text,jsonb,uuid,numeric,text)
    SECURITY INVOKER;
END $$;

COMMIT;
