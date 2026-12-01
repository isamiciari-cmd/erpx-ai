BEGIN;
SET LOCAL search_path = public, pg_catalog;

DO $$
DECLARE
  review record;
  write_policy pg_policies%ROWTYPE;
  read_policy pg_policies%ROWTYPE;
  policy_prefix constant text := 'erpx_company_write_';
BEGIN
  FOR review IN
    SELECT * FROM (VALUES
      ('attendance', 'HR users can manage attendance', 'Users can view attendance', '((company_id = get_user_company_id()) AND user_has_permission(''hr''::text))', '(company_id = get_user_company_id())'),
      ('branches', 'Admins can manage branches', 'Users can view branches', '((company_id = get_user_company_id()) AND user_has_permission(''admin''::text))', '(company_id = get_user_company_id())'),
      ('customers', 'Sales users can manage customers', 'Users can view customers', '((company_id = get_user_company_id()) AND user_has_permission(''sales''::text))', '(company_id = get_user_company_id())'),
      ('departments', 'HR can manage departments', 'Users can view departments', '((company_id = get_user_company_id()) AND user_has_permission(''hr''::text))', '(company_id = get_user_company_id())'),
      ('employees', 'HR users can manage employees', 'Users can view employees', '((company_id = get_user_company_id()) AND user_has_permission(''hr''::text))', '(company_id = get_user_company_id())'),
      ('inventory', 'Inventory managers can manage inventory', 'Users can view inventory', '((product_id IN ( SELECT products.id
   FROM products
  WHERE (products.company_id = get_user_company_id()))) AND user_has_permission(''inventory''::text))', '(product_id IN ( SELECT products.id
   FROM products
  WHERE (products.company_id = get_user_company_id())))'),
      ('product_categories', 'Inventory managers can manage categories', 'Users can view categories', '((company_id = get_user_company_id()) AND user_has_permission(''inventory''::text))', '(company_id = get_user_company_id())'),
      ('purchase_orders', 'Purchase users can manage POs', 'Users can view purchase orders', '((company_id = get_user_company_id()) AND user_has_permission(''purchases''::text))', '(company_id = get_user_company_id())'),
      ('sales_orders', 'Sales users can manage sales orders', 'Users can view sales orders', '((company_id = get_user_company_id()) AND user_has_permission(''sales''::text))', '(company_id = get_user_company_id())'),
      ('suppliers', 'Purchase users can manage suppliers', 'Users can view suppliers', '((company_id = get_user_company_id()) AND user_has_permission(''purchases''::text))', '(company_id = get_user_company_id())'),
      ('warehouses', 'Inventory managers can manage warehouses', 'Users can view warehouses', '((company_id = get_user_company_id()) AND user_has_permission(''inventory''::text))', '(company_id = get_user_company_id())')
    ) AS expected(table_name, write_name, read_name, write_qual, read_qual)
  LOOP
    SELECT * INTO write_policy FROM pg_policies
    WHERE schemaname = 'public' AND tablename = review.table_name AND policyname = review.write_name;
    IF NOT FOUND THEN CONTINUE; END IF;
    SELECT * INTO read_policy FROM pg_policies
    WHERE schemaname = 'public' AND tablename = review.table_name AND policyname = review.read_name;
    -- An installation without the reviewed pair has no matching overlap.
    IF NOT FOUND THEN CONTINUE; END IF;
    IF write_policy.cmd <> 'ALL' OR read_policy.cmd <> 'SELECT'
       OR write_policy.permissive <> 'PERMISSIVE' OR read_policy.permissive <> 'PERMISSIVE'
       OR write_policy.roles <> ARRAY['public'::name] OR read_policy.roles <> write_policy.roles
       OR write_policy.qual IS DISTINCT FROM replace(review.write_qual, chr(13), '')
       OR read_policy.qual IS DISTINCT FROM replace(review.read_qual, chr(13), '')
       OR write_policy.with_check IS NOT NULL OR read_policy.with_check IS NOT NULL
    THEN
      RAISE EXCEPTION 'Policies on public.% differ from the reviewed pair', review.table_name;
    END IF;

    -- The existing read condition subsumes the ALL condition. Keep its
    -- original audience and preserve the implicit WITH CHECK for writes.
    EXECUTE format('DROP POLICY %I ON public.%I', write_policy.policyname, review.table_name);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO PUBLIC WITH CHECK (%s)',
      policy_prefix || 'insert', review.table_name, write_policy.qual);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO PUBLIC USING (%s) WITH CHECK (%s)',
      policy_prefix || 'update', review.table_name, write_policy.qual, write_policy.qual);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO PUBLIC USING (%s)',
      policy_prefix || 'delete', review.table_name, write_policy.qual);
  END LOOP;
END $$;
COMMIT;
