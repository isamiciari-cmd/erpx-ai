BEGIN;
-- A known later cancellation is not evidence of the state at an earlier business cutoff.
-- Guard only recognized, in-scope documents with ambiguous history; normal historical reads continue.
CREATE FUNCTION erpx_private.assert_receivable_history(p_company uuid,p_as_of date,p_customer uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_as_of>=current_date THEN RETURN; END IF;
 IF EXISTS(
   SELECT FROM public.invoices i JOIN public.journal_entries j ON j.company_id=i.company_id AND j.entry_number='INV-'||i.id AND j.status='posted' AND j.entry_date<=p_as_of
   WHERE i.company_id=p_company AND(p_customer IS NULL OR i.customer_id=p_customer) AND erpx_private.financial_journal_in_scope(p_company,j.branch_id)
   AND i.status IN('cancelled','void','refunded') AND(i.updated_at AT TIME ZONE 'UTC')::date>p_as_of
 ) OR EXISTS(
   SELECT FROM public.payments p JOIN public.invoices i ON i.id=p.invoice_id AND i.company_id=p.company_id
   JOIN public.journal_entries issued ON issued.company_id=i.company_id AND issued.entry_number='INV-'||i.id AND issued.status='posted' AND issued.entry_date<=p_as_of
   WHERE p.company_id=p_company AND(p_customer IS NULL OR i.customer_id=p_customer) AND p.status IN('cancelled','refunded')
     AND(p.payment_date AT TIME ZONE 'UTC')::date<=p_as_of AND erpx_private.financial_journal_in_scope(p_company,issued.branch_id)
     AND EXISTS(SELECT FROM public.journal_entries receipt WHERE receipt.company_id=p.company_id AND receipt.status='posted' AND receipt.entry_date<=p_as_of
       AND(receipt.entry_number=p.payment_number OR EXISTS(SELECT FROM public.customer_receipt_allocations a JOIN public.customer_receipts r ON r.id=a.receipt_id WHERE a.payment_id=p.id AND r.journal_id=receipt.id)
         OR(p.payment_number LIKE 'ADV-%' AND receipt.entry_number=regexp_replace(p.payment_number,'-[0-9]+$',''))))
 ) THEN
   RAISE EXCEPTION 'Historical receivable balance unavailable: a later cancellation or an undated recognized-payment correction lacks a complete dated correction trail.' USING ERRCODE='55000';
 END IF;
END $$;
DO $$ DECLARE definition text; needle text; BEGIN
 definition:=pg_get_functiondef('public.receivable_aging(uuid,date,uuid)'::regprocedure);
 needle:='  RETURN QUERY SELECT i.id';
 IF position(needle IN definition)=0 THEN RAISE EXCEPTION 'Unrecognized receivable aging implementation.'; END IF;
 definition:=replace(definition,needle,'  PERFORM erpx_private.assert_receivable_history(p_company,p_as_of,p_customer);'||chr(10)||needle);
 EXECUTE definition;
 definition:=pg_get_functiondef('erpx_private.customer_statement_without_opening(uuid,uuid,date)'::regprocedure);
 needle:=' WITH recognized AS';
 IF position(needle IN definition)=0 THEN RAISE EXCEPTION 'Unrecognized customer statement implementation.'; END IF;
 definition:=replace(definition,needle,' PERFORM erpx_private.assert_receivable_history(p_company,p_as_of,p_customer);'||chr(10)||needle);
 EXECUTE definition;
END $$;

REVOKE ALL ON FUNCTION erpx_private.assert_receivable_history(uuid,date,uuid) FROM PUBLIC,anon,authenticated;
COMMIT;
