-- Restrictive branch fences for legacy transactional endpoints.
-- Complements (does not replace) the financial engine's posted-journal scope.
BEGIN;
CREATE OR REPLACE FUNCTION erpx_private.document_in_scope(p_company uuid,p_branch uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p_company=public.get_user_company_id() AND EXISTS(
  SELECT 1 FROM public.users u WHERE u.id=auth.uid() AND u.status='active'
   AND u.company_id=p_company AND (u.branch_id IS NULL OR u.branch_id=p_branch)
 ) AND (p_branch IS NULL OR EXISTS(SELECT 1 FROM public.branches b
   WHERE b.id=p_branch AND b.company_id=p_company AND b.status='active'));
$$;
CREATE OR REPLACE FUNCTION erpx_private.invoice_parent_in_scope(p_invoice uuid,p_company uuid,p_branch uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p_invoice IS NULL OR EXISTS(SELECT 1 FROM public.invoices i WHERE i.id=p_invoice
   AND i.company_id=p_company AND i.branch_id IS NOT DISTINCT FROM p_branch
   AND erpx_private.document_in_scope(i.company_id,i.branch_id));
$$;
CREATE OR REPLACE FUNCTION erpx_private.sale_parent_in_scope(p_sale uuid,p_company uuid,p_branch uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p_sale IS NULL OR EXISTS(SELECT 1 FROM public.sales s WHERE s.id=p_sale
   AND s.company_id=p_company AND s.branch_id IS NOT DISTINCT FROM p_branch
   AND erpx_private.document_in_scope(s.company_id,s.branch_id));
$$;
REVOKE ALL ON FUNCTION erpx_private.document_in_scope(uuid,uuid),
 erpx_private.invoice_parent_in_scope(uuid,uuid,uuid),erpx_private.sale_parent_in_scope(uuid,uuid,uuid) FROM PUBLIC,anon;
-- Required by RLS only. erpx_private is not an API-exposed schema.
GRANT EXECUTE ON FUNCTION erpx_private.document_in_scope(uuid,uuid),
 erpx_private.invoice_parent_in_scope(uuid,uuid,uuid),erpx_private.sale_parent_in_scope(uuid,uuid,uuid) TO authenticated;
CREATE POLICY erpx_invoice_branch_fence ON public.invoices AS RESTRICTIVE FOR ALL TO authenticated
 USING(erpx_private.document_in_scope(company_id,branch_id))
 WITH CHECK(erpx_private.document_in_scope(company_id,branch_id));
CREATE POLICY erpx_sale_branch_fence ON public.sales AS RESTRICTIVE FOR ALL TO authenticated
 USING(erpx_private.document_in_scope(company_id,branch_id) AND erpx_private.invoice_parent_in_scope(invoice_id,company_id,branch_id))
 WITH CHECK(erpx_private.document_in_scope(company_id,branch_id) AND erpx_private.invoice_parent_in_scope(invoice_id,company_id,branch_id));
CREATE POLICY erpx_payment_branch_fence ON public.payments AS RESTRICTIVE FOR ALL TO authenticated
 USING(erpx_private.document_in_scope(company_id,branch_id) AND erpx_private.invoice_parent_in_scope(invoice_id,company_id,branch_id) AND erpx_private.sale_parent_in_scope(sale_id,company_id,branch_id))
 WITH CHECK(erpx_private.document_in_scope(company_id,branch_id) AND erpx_private.invoice_parent_in_scope(invoice_id,company_id,branch_id) AND erpx_private.sale_parent_in_scope(sale_id,company_id,branch_id));
CREATE POLICY erpx_invoice_line_branch_fence ON public.invoice_lines AS RESTRICTIVE FOR ALL TO authenticated
 USING(EXISTS(SELECT 1 FROM public.invoices i WHERE i.id=invoice_id AND erpx_private.document_in_scope(i.company_id,i.branch_id)))
 WITH CHECK(EXISTS(SELECT 1 FROM public.invoices i WHERE i.id=invoice_id AND erpx_private.document_in_scope(i.company_id,i.branch_id)));

CREATE FUNCTION erpx_private.guard_document_branch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor_branch uuid;
BEGIN
 IF auth.uid() IS NULL THEN RETURN NEW; END IF; -- trusted local/server fixture path
 IF TG_OP='UPDATE' AND (NEW.company_id IS DISTINCT FROM OLD.company_id OR NEW.branch_id IS DISTINCT FROM OLD.branch_id) THEN
   RAISE EXCEPTION 'Document company and branch are immutable' USING ERRCODE='42501';
 END IF;
 IF TG_OP='INSERT' AND NEW.branch_id IS NULL THEN
   SELECT branch_id INTO actor_branch FROM public.users WHERE id=auth.uid() AND company_id=NEW.company_id;
   NEW.branch_id:=actor_branch;
 END IF;
 IF NOT coalesce(erpx_private.document_in_scope(NEW.company_id,NEW.branch_id),false) THEN
   RAISE EXCEPTION 'Document branch access denied' USING ERRCODE='42501';
 END IF;
 IF TG_TABLE_NAME IN ('sales','payments') THEN
   IF NOT erpx_private.invoice_parent_in_scope(NEW.invoice_id,NEW.company_id,NEW.branch_id) THEN
     RAISE EXCEPTION 'Invoice parent branch mismatch' USING ERRCODE='42501';
   END IF;
 END IF;
 IF TG_TABLE_NAME='payments' THEN
   IF NOT erpx_private.sale_parent_in_scope(NEW.sale_id,NEW.company_id,NEW.branch_id) THEN
     RAISE EXCEPTION 'Sale parent branch mismatch' USING ERRCODE='42501';
   END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erpx_private.guard_document_branch() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER erpx_guard_invoice_branch BEFORE INSERT OR UPDATE ON public.invoices FOR EACH ROW EXECUTE FUNCTION erpx_private.guard_document_branch();
CREATE TRIGGER erpx_guard_sale_branch BEFORE INSERT OR UPDATE ON public.sales FOR EACH ROW EXECUTE FUNCTION erpx_private.guard_document_branch();
CREATE TRIGGER erpx_guard_payment_branch BEFORE INSERT OR UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION erpx_private.guard_document_branch();

CREATE FUNCTION erpx_private.assert_invoice_scope(p_invoice uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE row_company uuid; row_branch uuid;
BEGIN
 SELECT company_id,branch_id INTO row_company,row_branch FROM public.invoices WHERE id=p_invoice FOR UPDATE;
 IF NOT FOUND OR NOT coalesce(erpx_private.document_in_scope(row_company,row_branch),false) THEN
   RAISE EXCEPTION 'Invoice branch access denied' USING ERRCODE='42501';
 END IF;
END $$;
REVOKE ALL ON FUNCTION erpx_private.assert_invoice_scope(uuid) FROM PUBLIC,anon,authenticated;
-- Preserve the complete known canonical implementations and add only an entry
-- guard BEFORE any idempotent return. A later mapping resolver preserves it.
DO $$ DECLARE signature text; definition text;
BEGIN
 FOREACH signature IN ARRAY ARRAY['public.issue_invoice(uuid)','public.record_invoice_payment(uuid,numeric,text,text,uuid)'] LOOP
  definition:=replace(pg_get_functiondef(signature::regprocedure),E'\r\n',E'\n');
  IF position('erpx_private.assert_invoice_scope' IN definition)>0 THEN CONTINUE; END IF;
  IF position('p_invoice_id' IN definition)=0 OR position(E'\nBEGIN\n' IN definition)=0 THEN
    RAISE EXCEPTION 'Unexpected legacy invoice RPC body; explicit review required';
  END IF;
  definition:=replace(definition,E'\nBEGIN\n',E'\nBEGIN\n  PERFORM erpx_private.assert_invoice_scope(p_invoice_id);\n');
  EXECUTE definition;
 END LOOP;
END $$;
COMMIT;
