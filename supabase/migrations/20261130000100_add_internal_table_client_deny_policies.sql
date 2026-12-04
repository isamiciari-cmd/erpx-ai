BEGIN;

DO $migration$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'integration_usage', 'kv_store_49449ec8', 'product_batches',
    'product_serial_numbers', 'product_supplier_items', 'system_settings'
  ] LOOP
    IF to_regclass(format('public.%I', table_name)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
      EXECUTE format('DROP POLICY IF EXISTS erpx_internal_client_deny ON public.%I', table_name);
      EXECUTE format(
        'CREATE POLICY erpx_internal_client_deny ON public.%I AS RESTRICTIVE
          FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)', table_name
      );
    END IF;
  END LOOP;
END;
$migration$;

COMMIT;
