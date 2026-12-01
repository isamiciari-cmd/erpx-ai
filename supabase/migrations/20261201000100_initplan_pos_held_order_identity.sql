BEGIN;
SET LOCAL search_path = public, pg_catalog;

DO $$
DECLARE
  expected text := '((company_id = get_user_company_id()) AND (cashier_id = auth.uid()) AND ((status)::text = ''on_hold''::text) AND user_has_permission(''pos_access''::text))';
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'sales'
      AND policyname = 'erpx_cashier_held_orders'
      AND permissive = 'PERMISSIVE' AND cmd = 'ALL'
      AND roles = ARRAY['authenticated'::name]
      AND qual = expected AND with_check = expected
  ) OR NOT EXISTS (
    SELECT FROM pg_proc WHERE oid = 'auth.uid()'::regprocedure AND provolatile = 's'
  ) THEN
    RAISE EXCEPTION 'Held-order policy or auth.uid() differs from the reviewed definition';
  END IF;
END $$;

-- Read the statement's authenticated user once. Row-dependent checks stay in place.
ALTER POLICY erpx_cashier_held_orders ON public.sales
  USING (
    company_id = public.get_user_company_id()
    AND cashier_id = (SELECT auth.uid())
    AND status = 'on_hold'
    AND public.user_has_permission('pos_access')
  )
  WITH CHECK (
    company_id = public.get_user_company_id()
    AND cashier_id = (SELECT auth.uid())
    AND status = 'on_hold'
    AND public.user_has_permission('pos_access')
  );
COMMIT;
