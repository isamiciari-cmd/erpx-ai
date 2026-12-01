BEGIN;
SET LOCAL search_path = public, pg_catalog;

DO $$
BEGIN
  -- New installations already have command-specific product policies.
  IF NOT EXISTS (
    SELECT FROM pg_policies WHERE schemaname = 'public' AND tablename = 'products'
      AND policyname IN ('Inventory managers can manage products', 'Users can view products')
  ) THEN
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT FROM pg_policies WHERE schemaname = 'public' AND tablename = 'products'
      AND policyname = 'Inventory managers can manage products' AND cmd = 'ALL'
      AND permissive = 'PERMISSIVE' AND roles = ARRAY['public'::name]
      AND qual = '((company_id = get_user_company_id()) AND user_has_permission(''inventory''::text))'
      AND with_check IS NULL
  ) OR NOT EXISTS (
    SELECT FROM pg_policies WHERE schemaname = 'public' AND tablename = 'products'
      AND policyname = 'Users can view products' AND cmd = 'SELECT'
      AND permissive = 'PERMISSIVE' AND roles = ARRAY['public'::name]
      AND qual = '(company_id = get_user_company_id())' AND with_check IS NULL
  ) THEN
    RAISE EXCEPTION 'The product policies differ from the reviewed hosted definitions';
  END IF;

  -- Same-company readers already encompass every qualifying inventory manager.
  DROP POLICY "Inventory managers can manage products" ON public.products;
  CREATE POLICY "Product inventory insert" ON public.products FOR INSERT TO PUBLIC
    WITH CHECK (company_id = public.get_user_company_id() AND public.user_has_permission('inventory'));
  CREATE POLICY "Product inventory update" ON public.products FOR UPDATE TO PUBLIC
    USING (company_id = public.get_user_company_id() AND public.user_has_permission('inventory'))
    WITH CHECK (company_id = public.get_user_company_id() AND public.user_has_permission('inventory'));
  CREATE POLICY "Product inventory delete" ON public.products FOR DELETE TO PUBLIC
    USING (company_id = public.get_user_company_id() AND public.user_has_permission('inventory'));
END $$;

COMMIT;
