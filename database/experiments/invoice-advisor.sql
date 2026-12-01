-- Independent proposal for the reviewed hosted invoice schema.
BEGIN;
SET LOCAL search_path = public, pg_catalog;

DO $$
DECLARE
  legacy_index regclass := to_regclass('public.idx_invoices_date');
  canonical_index regclass := to_regclass('public.idx_invoices_issue_date');
BEGIN
  IF legacy_index IS NOT NULL THEN
    IF canonical_index IS NULL OR
       pg_get_indexdef(legacy_index) IS DISTINCT FROM
       replace(pg_get_indexdef(canonical_index), 'INDEX idx_invoices_issue_date ', 'INDEX idx_invoices_date ') OR
       NOT EXISTS (
         SELECT FROM pg_index WHERE indexrelid = canonical_index
           AND indrelid = 'public.invoices'::regclass AND indisvalid AND indisready
       ) OR EXISTS (
         SELECT FROM pg_index WHERE indexrelid = legacy_index AND (indisclustered OR indisreplident)
       ) OR EXISTS (
         SELECT FROM pg_constraint WHERE conindid = legacy_index
       ) THEN
      RAISE EXCEPTION 'The invoice date indexes differ from the reviewed definitions';
    END IF;
    DROP INDEX public.idx_invoices_date;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_policies WHERE schemaname = 'public' AND tablename = 'invoices'
      AND policyname = 'Finance users can manage invoices' AND cmd = 'ALL'
      AND permissive = 'PERMISSIVE' AND roles = ARRAY['public'::name]
      AND qual = '((company_id = get_user_company_id()) AND user_has_permission(''finance''::text))'
      AND with_check IS NULL
  ) OR NOT EXISTS (
    SELECT FROM pg_policies WHERE schemaname = 'public' AND tablename = 'invoices'
      AND policyname = 'Users can view invoices' AND cmd = 'SELECT'
      AND permissive = 'PERMISSIVE' AND roles = ARRAY['public'::name]
      AND qual = '(company_id = get_user_company_id())'
  ) THEN
    RAISE EXCEPTION 'The invoice policies differ from the reviewed hosted definitions';
  END IF;
END $$;

-- Company readers already encompass all finance readers. Preserve the
-- former ALL policy on each write command and leave restrictive policies intact.
DROP POLICY "Finance users can manage invoices" ON public.invoices;
CREATE POLICY "Invoice finance insert" ON public.invoices FOR INSERT
  WITH CHECK (company_id = public.get_user_company_id() AND public.user_has_permission('finance'));
CREATE POLICY "Invoice finance update" ON public.invoices FOR UPDATE
  USING (company_id = public.get_user_company_id() AND public.user_has_permission('finance'))
  WITH CHECK (company_id = public.get_user_company_id() AND public.user_has_permission('finance'));
CREATE POLICY "Invoice finance delete" ON public.invoices FOR DELETE
  USING (company_id = public.get_user_company_id() AND public.user_has_permission('finance'));
COMMIT;
