BEGIN;

ALTER FUNCTION public.update_updated_at_column() SET search_path = '';
ALTER FUNCTION public.set_updated_at() SET search_path = '';

-- This trigger and sequence exist on the hosted schema, but not on fresh installs.
DO $migration$
BEGIN
  IF to_regprocedure('public.generate_product_item_code()') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION public.generate_product_item_code()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = ''
    AS $function$
    BEGIN
      IF NEW.item_code IS NULL OR pg_catalog.btrim(NEW.item_code) = '' THEN
        NEW.item_code := 'ITM-' || EXTRACT(YEAR FROM CURRENT_DATE)::integer::text
          || '-' || pg_catalog.lpad(
            pg_catalog.nextval('public.product_item_code_seq'::pg_catalog.regclass)::text, 6, '0'
          );
      END IF;
      RETURN NEW;
    END;
    $function$;
  END IF;
END;
$migration$;

COMMIT;
