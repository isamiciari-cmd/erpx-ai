BEGIN;

-- These legacy tables can be absent on a fresh canonical install.
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'kv_store_49449ec8', 'product_batches', 'product_serial_numbers',
    'product_supplier_items', 'system_settings'
  ] LOOP
    IF to_regclass(format('public.%I', table_name)) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM anon, authenticated', table_name);
    END IF;
  END LOOP;
END $$;

COMMIT;
