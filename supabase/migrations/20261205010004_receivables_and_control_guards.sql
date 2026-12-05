BEGIN;
CREATE TABLE public.customer_advance_applications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES public.companies(id),
 receipt_id uuid NOT NULL REFERENCES public.customer_receipts(id),amount numeric(18,2) NOT NULL CHECK(amount>0),
 application_date date NOT NULL,allocations jsonb NOT NULL,journal_id uuid NOT NULL UNIQUE REFERENCES public.journal_entries(id),
 request_id uuid NOT NULL,created_by uuid NOT NULL REFERENCES public.users(id),UNIQUE(company_id,request_id)
);
ALTER TABLE public.customer_advance_applications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_advance_applications FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.customer_advance_applications TO authenticated;
CREATE POLICY financial_read ON public.customer_advance_applications FOR SELECT TO authenticated
 USING(EXISTS(SELECT FROM public.customer_receipts r WHERE r.id=receipt_id));

CREATE FUNCTION erpx_private.operational_financial_account(p_company uuid,p_key text,p_legacy text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result uuid;
BEGIN
 IF EXISTS(SELECT FROM public.financial_account_mappings WHERE company_id=p_company AND mapping_key=p_key) THEN
   RETURN erpx_private.financial_account(p_company,p_key);
 END IF;
 SELECT id INTO result FROM public.chart_of_accounts WHERE company_id=p_company AND account_code=p_legacy AND is_active AND is_posting;
 IF result IS NULL THEN RAISE EXCEPTION 'Activate the existing operational control account.' USING ERRCODE='22023'; END IF;
 RETURN result;
END $$;
-- Preserve the existing invoice command, calculation, tax validation, permissions and source identity.
-- Change only account resolution. Abort on an unrecognized baseline instead of replacing arbitrary SQL.
DO $$ DECLARE definition text; needle text; target text; field text; pair text[]; BEGIN
 definition:=pg_get_functiondef('public.issue_invoice(uuid)'::regprocedure);
 FOREACH pair SLICE 1 IN ARRAY ARRAY[ARRAY['v_ar','receivables','ERPX-AR'],ARRAY['v_revenue','revenue','ERPX-POS-SALES'],ARRAY['v_tax_account','output_vat','ERPX-POS-VAT']] LOOP
   needle:=format('SELECT id INTO %s FROM public.chart_of_accounts WHERE company_id=v_invoice.company_id AND account_code=%L;',pair[1],pair[3]);
   IF position(needle IN definition)=0 THEN RAISE EXCEPTION 'Unrecognized invoice account resolver: %.',pair[1]; END IF;
   target:=format('%s:=erpx_private.operational_financial_account(v_invoice.company_id,%L,%L);',pair[1],pair[2],pair[3]);
   definition:=replace(definition,needle,target);
 END LOOP;
 EXECUTE definition;
 definition:=pg_get_functiondef('public.record_invoice_payment(uuid,numeric,text,text,uuid)'::regprocedure);
 needle:='SELECT id INTO v_ar FROM public.chart_of_accounts WHERE company_id=v_invoice.company_id AND account_code=''ERPX-AR'' AND is_active;';
 IF position(needle IN definition)=0 THEN RAISE EXCEPTION 'Unrecognized legacy receipt AR resolver.'; END IF;
 definition:=replace(definition,needle,'v_ar:=erpx_private.operational_financial_account(v_invoice.company_id,''receivables'',''ERPX-AR'');');
 needle:='SELECT id INTO v_cash FROM public.chart_of_accounts WHERE company_id=v_invoice.company_id AND account_code=CASE WHEN p_method=''cash'' THEN ''ERPX-POS-CASH'' ELSE ''ERPX-POS-CARD'' END AND is_active;';
 IF position(needle IN definition)=0 THEN RAISE EXCEPTION 'Unrecognized legacy receipt settlement resolver.'; END IF;
 definition:=replace(definition,needle,'v_cash:=erpx_private.operational_financial_account(v_invoice.company_id,CASE WHEN p_method=''cash'' THEN ''cash'' ELSE ''bank_settlement'' END,CASE WHEN p_method=''cash'' THEN ''ERPX-POS-CASH'' ELSE ''ERPX-POS-CARD'' END);');
 EXECUTE definition;
 definition:=pg_get_functiondef('public.receive_stock(uuid,uuid,uuid,integer,text,uuid)'::regprocedure);
 FOREACH pair SLICE 1 IN ARRAY ARRAY[ARRAY['v_stock','inventory','ERPX-POS-STOCK'],ARRAY['v_clearing','receipt_clearing','ERPX-GRN-CLEARING']] LOOP
   needle:=format('SELECT id INTO %s FROM public.chart_of_accounts WHERE company_id=p_company_id AND account_code=%L AND is_active;',pair[1],pair[3]);
   IF position(needle IN definition)=0 THEN RAISE EXCEPTION 'Unrecognized stock receipt resolver.'; END IF;
   definition:=replace(definition,needle,format('%s:=erpx_private.operational_financial_account(p_company_id,%L,%L);',pair[1],pair[2],pair[3]));
 END LOOP;
 EXECUTE definition;
 definition:=pg_get_functiondef('public.complete_pos_sale(uuid,uuid,uuid,uuid,text,uuid,jsonb,numeric,text,uuid,uuid)'::regprocedure);
 FOREACH pair SLICE 1 IN ARRAY ARRAY[ARRAY['sales_account','revenue','ERPX-POS-SALES'],ARRAY['vat_account','output_vat','ERPX-POS-VAT'],ARRAY['inventory_account','inventory','ERPX-POS-STOCK'],ARRAY['cost_account','cost_of_goods_sold','ERPX-POS-COGS']] LOOP
   needle:=format('SELECT a.id INTO %s FROM public.chart_of_accounts a WHERE a.company_id = p_company_id AND a.account_code = %L AND a.is_active;',pair[1],pair[3]);
   IF position(needle IN definition)=0 THEN RAISE EXCEPTION 'Unrecognized checkout resolver: %.',pair[1]; END IF;
   definition:=replace(definition,needle,format('%s:=erpx_private.operational_financial_account(p_company_id,%L,%L);',pair[1],pair[2],pair[3]));
 END LOOP;
 needle:='SELECT a.id INTO settlement_account FROM public.chart_of_accounts a WHERE a.company_id = p_company_id AND a.account_code = CASE WHEN p_payment_method = ''cash'' THEN ''ERPX-POS-CASH'' ELSE ''ERPX-POS-CARD'' END AND a.is_active;';
 IF position(needle IN definition)=0 THEN RAISE EXCEPTION 'Unrecognized checkout settlement resolver.'; END IF;
 definition:=replace(definition,needle,'settlement_account:=erpx_private.operational_financial_account(p_company_id,CASE WHEN p_payment_method=''cash'' THEN ''cash'' ELSE ''bank_settlement'' END,CASE WHEN p_payment_method=''cash'' THEN ''ERPX-POS-CASH'' ELSE ''ERPX-POS-CARD'' END);');
 EXECUTE definition;
END $$;

CREATE OR REPLACE FUNCTION public.preview_receivable_control(p_company uuid,p_as_of date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE gl numeric; subledger numeric; account uuid;
BEGIN
 SELECT coalesce(sum(x.outstanding),0) INTO subledger FROM public.receivable_aging(p_company,p_as_of,NULL) x;
 account:=erpx_private.operational_financial_account(p_company,'receivables','ERPX-AR');
 SELECT coalesce(sum(l.debit_amount-l.credit_amount),0) INTO gl FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id
 WHERE j.company_id=p_company AND j.status='posted' AND j.entry_date<=p_as_of AND l.account_id=account AND erpx_private.financial_journal_in_scope(p_company,j.branch_id);
 RETURN jsonb_build_object('ledger',gl,'subledger',subledger,'difference',gl-subledger);
END $$;

CREATE FUNCTION public.apply_customer_advance(p_company uuid,p_receipt uuid,p_date date,p_allocations jsonb,p_reference text,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE receipt public.customer_receipts%ROWTYPE; invoice public.invoices%ROWTYPE; result public.customer_advance_applications%ROWTYPE;
 item jsonb; total numeric:=0; amount numeric; used numeric; replay uuid; journal uuid; position integer:=0;
BEGIN
 SELECT * INTO receipt FROM public.customer_receipts WHERE id=p_receipt AND company_id=p_company FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Customer advance unavailable.' USING ERRCODE='42501'; END IF;
 PERFORM erpx_private.require_financial_access(p_company,receipt.branch_id,true);
 IF p_date IS NULL OR p_date<receipt.receipt_date OR p_date>current_date OR jsonb_typeof(p_allocations) IS DISTINCT FROM 'array'
   OR jsonb_array_length(p_allocations) NOT BETWEEN 1 AND 200 OR length(btrim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 100 THEN
   RAISE EXCEPTION 'Valid advance application date, invoice allocations and reference required.' USING ERRCODE='22023'; END IF;
 replay:=erpx_private.begin_financial_command(p_company,p_request,'customer_advance',jsonb_build_object('receipt',p_receipt,'date',p_date,'allocations',p_allocations,'reference',p_reference));
 IF replay IS NOT NULL THEN RETURN(SELECT to_jsonb(a)||jsonb_build_object('remaining',receipt.unapplied_amount-(SELECT coalesce(sum(x.amount),0) FROM public.customer_advance_applications x WHERE x.receipt_id=p_receipt)) FROM public.customer_advance_applications a WHERE id=replay); END IF;
 IF(SELECT count(DISTINCT value->>'invoice_id') FROM jsonb_array_elements(p_allocations))<>jsonb_array_length(p_allocations) THEN RAISE EXCEPTION 'Duplicate invoice allocation.' USING ERRCODE='22023'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_allocations) ORDER BY value->>'invoice_id' LOOP
   amount:=erpx_private.financial_money((item->>'amount')::numeric,true);
   SELECT * INTO invoice FROM public.invoices WHERE id=(item->>'invoice_id')::uuid AND company_id=p_company AND customer_id=receipt.customer_id FOR UPDATE;
   IF NOT FOUND OR invoice.issue_date>p_date OR invoice.status NOT IN('issued','partial','unpaid','overdue') OR amount>invoice.amount_due
     OR NOT EXISTS(SELECT FROM public.journal_entries WHERE company_id=p_company AND entry_number='INV-'||invoice.id AND status='posted' AND branch_id IS NOT DISTINCT FROM receipt.branch_id) THEN
     RAISE EXCEPTION 'Outstanding recognized customer invoice in the advance branch required.' USING ERRCODE='42501'; END IF;
   total:=total+amount;
 END LOOP;
 SELECT coalesce(sum(a.amount),0) INTO used FROM public.customer_advance_applications a WHERE a.receipt_id=p_receipt;
 IF total>receipt.unapplied_amount-used THEN RAISE EXCEPTION 'Customer advance is overallocated.' USING ERRCODE='22023'; END IF;
 journal:=erpx_private.write_financial_journal(p_company,receipt.branch_id,p_date,'ADV-'||p_request,'Customer advance application '||p_reference,
   jsonb_build_array(jsonb_build_object('account_id',erpx_private.financial_account(p_company,'customer_advances'),'debit',total,'credit',0),
     jsonb_build_object('account_id',erpx_private.financial_account(p_company,'receivables'),'debit',0,'credit',total)));
 INSERT INTO public.customer_advance_applications(company_id,receipt_id,amount,application_date,allocations,journal_id,request_id,created_by)
 VALUES(p_company,p_receipt,total,p_date,p_allocations,journal,p_request,auth.uid()) RETURNING * INTO result;
 FOR item IN SELECT value FROM jsonb_array_elements(p_allocations) ORDER BY value->>'invoice_id' LOOP
   position:=position+1;
   INSERT INTO public.payments(company_id,branch_id,customer_id,invoice_id,payment_number,payment_date,payment_method,amount,currency_code,reference_number,status,created_by)
   SELECT p_company,receipt.branch_id,receipt.customer_id,(item->>'invoice_id')::uuid,'ADV-'||p_request||'-'||position,p_date::timestamp AT TIME ZONE 'UTC','bank_transfer',(item->>'amount')::numeric,c.currency,p_reference,'completed',auth.uid()
   FROM public.companies c WHERE c.id=p_company;
 END LOOP;
 PERFORM erpx_private.finish_financial_command(p_company,p_request,result.id);
 PERFORM erpx_private.financial_audit(p_company,'customer_advance_applied','customer_advance',result.id,jsonb_build_object('receipt_id',p_receipt,'amount',total,'remaining',receipt.unapplied_amount-used-total));
 RETURN to_jsonb(result)||jsonb_build_object('remaining',receipt.unapplied_amount-used-total);
END $$;
CREATE FUNCTION public.financial_receivable_aging(p_company uuid,p_as_of date,p_customer uuid DEFAULT NULL)
RETURNS TABLE(invoice_id uuid,invoice_number varchar,customer_id uuid,due_date date,currency_code varchar,outstanding numeric,overdue_days integer,bucket text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE buckets jsonb;
BEGIN
 SELECT policy->'aging_buckets' INTO buckets FROM public.financial_policies WHERE company_id=p_company;
 RETURN QUERY SELECT a.*,CASE WHEN a.overdue_days=0 THEN 'current' WHEN a.overdue_days<=coalesce((buckets->>0)::int,30) THEN 'bucket_1'
   WHEN a.overdue_days<=coalesce((buckets->>1)::int,60) THEN 'bucket_2' WHEN a.overdue_days<=coalesce((buckets->>2)::int,90) THEN 'bucket_3' ELSE 'older' END
 FROM public.receivable_aging(p_company,p_as_of,p_customer) a;
END $$;
CREATE FUNCTION public.customer_statement(p_company uuid,p_customer uuid,p_as_of date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE entries jsonb; total numeric; advances numeric;
BEGIN
 IF p_as_of IS NULL OR p_as_of>current_date OR NOT public.business_can_access(p_company,'finance_journal',false)
   OR NOT EXISTS(SELECT FROM public.customers WHERE id=p_customer AND company_id=p_company) THEN RAISE EXCEPTION 'Customer statement unavailable.' USING ERRCODE='42501'; END IF;
 WITH recognized AS(SELECT i.*,j.branch_id posting_branch FROM public.invoices i JOIN public.journal_entries j ON j.company_id=i.company_id AND j.entry_number='INV-'||i.id AND j.status='posted'
   WHERE i.company_id=p_company AND i.customer_id=p_customer AND i.issue_date<=p_as_of AND i.status NOT IN('draft','cancelled','void','refunded') AND erpx_private.financial_journal_in_scope(p_company,j.branch_id)),
 movements AS(
 SELECT i.issue_date date,i.invoice_number::text reference,'invoice' kind,i.id document_id,i.total_amount debit,0::numeric credit FROM recognized i
 UNION ALL SELECT(p.payment_date AT TIME ZONE 'UTC')::date,p.payment_number::text,'receipt',p.id,0,p.amount FROM public.payments p JOIN recognized i ON i.id=p.invoice_id
   WHERE p.company_id=p_company AND p.status='completed' AND(p.payment_date AT TIME ZONE 'UTC')::date<=p_as_of),
 running AS(SELECT *,sum(debit-credit) OVER(ORDER BY date,kind,document_id) balance FROM movements)
 SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY date,kind,document_id),'[]'),coalesce(sum(debit-credit),0) INTO entries,total FROM running r;
 SELECT coalesce(sum(r.unapplied_amount-coalesce(a.amount,0)),0) INTO advances FROM public.customer_receipts r
 LEFT JOIN LATERAL(SELECT sum(x.amount) amount FROM public.customer_advance_applications x WHERE x.receipt_id=r.id AND x.application_date<=p_as_of) a ON true
 WHERE r.company_id=p_company AND r.customer_id=p_customer AND r.receipt_date<=p_as_of AND erpx_private.financial_journal_in_scope(p_company,r.branch_id);
 RETURN jsonb_build_object('entries',entries,'balance',total,'unapplied_advances',advances);
END $$;
CREATE FUNCTION erpx_private.guard_finalized_financial_year()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF OLD.locked AND NOT NEW.locked AND EXISTS(SELECT FROM public.financial_year_closes c WHERE c.company_id=OLD.company_id AND c.status='posted' AND c.starts_on<=OLD.ends_on AND c.ends_on>=OLD.starts_on) THEN
   RAISE EXCEPTION 'A finalized fiscal year requires a separately authorized close reversal, not ordinary period reopening.' USING ERRCODE='55000'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER erpx_finalized_year_reopen BEFORE UPDATE ON public.financial_periods FOR EACH ROW EXECUTE FUNCTION erpx_private.guard_finalized_financial_year();

-- Standard cost cannot be silently rewritten while owned stock remains on hand.
CREATE FUNCTION erpx_private.guard_financial_inventory_cost()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF OLD.cost_price IS DISTINCT FROM NEW.cost_price AND EXISTS(SELECT FROM public.inventory i WHERE i.product_id=OLD.id AND i.quantity_available<>0)
   AND EXISTS(SELECT FROM public.supplier_bills b WHERE b.company_id=OLD.company_id AND b.status='posted' AND EXISTS(SELECT FROM jsonb_array_elements(b.lines) l WHERE l->>'product_id'=OLD.id::text)) THEN
   RAISE EXCEPTION 'Received supplier inventory requires an approved revaluation before changing standard cost.' USING ERRCODE='55000'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER erpx_supplier_inventory_cost BEFORE UPDATE OF cost_price ON public.products FOR EACH ROW EXECUTE FUNCTION erpx_private.guard_financial_inventory_cost();
CREATE FUNCTION public.preview_financial_year_close(p_company uuid,p_close uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE item public.financial_year_closes%ROWTYPE; pending bigint; imbalanced bigint; result numeric; controls jsonb;
BEGIN
 PERFORM erpx_private.require_financial_access(p_company,NULL,false,true);
 SELECT * INTO item FROM public.financial_year_closes WHERE id=p_close AND company_id=p_company;
 IF NOT FOUND THEN RAISE EXCEPTION 'Financial close unavailable.' USING ERRCODE='42501'; END IF;
 SELECT count(*) INTO pending FROM public.business_records WHERE company_id=p_company AND module='finance_journal' AND status IN('draft','submitted','approved') AND record_date BETWEEN item.starts_on AND item.ends_on;
 pending:=pending+(SELECT count(*) FROM public.supplier_bills WHERE company_id=p_company AND status IN('draft','submitted','approved') AND invoice_date BETWEEN item.starts_on AND item.ends_on)
   +(SELECT count(*) FROM public.journal_entries WHERE company_id=p_company AND status<>'posted' AND entry_date BETWEEN item.starts_on AND item.ends_on);
 SELECT count(*) INTO imbalanced FROM(SELECT j.id FROM public.journal_entries j LEFT JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id
   WHERE j.company_id=p_company AND j.status='posted' AND j.entry_date BETWEEN item.starts_on AND item.ends_on GROUP BY j.id
   HAVING coalesce(sum(l.debit_amount),0)<=0 OR sum(l.debit_amount) IS DISTINCT FROM sum(l.credit_amount)) invalid;
 SELECT coalesce(sum(l.credit_amount-l.debit_amount),0) INTO result FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id
   JOIN public.chart_of_accounts a ON a.id=l.account_id WHERE j.company_id=p_company AND j.status='posted' AND j.entry_date BETWEEN item.starts_on AND item.ends_on AND a.account_type IN('revenue','income','expense');
 controls:=public.read_financial_reconciliation(p_company,item.ends_on);
 RETURN jsonb_build_object('pending',pending,'imbalanced',imbalanced,'reconciliation',controls,'period_result',result,
   'status',item.status,'unchanged_since_review',item.approved_fingerprint=erpx_private.financial_close_fingerprint(p_company,item.starts_on,item.ends_on),
   'accountant_approval','not_recorded','policy_review_status','pending_accountant_review');
END $$;
REVOKE ALL ON FUNCTION erpx_private.operational_financial_account(uuid,text,text),erpx_private.guard_finalized_financial_year(),erpx_private.guard_financial_inventory_cost() FROM PUBLIC,anon,authenticated;
DO $$ DECLARE f record; BEGIN
 FOR f IN SELECT p.oid::regprocedure signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
 AND p.proname IN('apply_customer_advance','financial_receivable_aging','customer_statement','preview_financial_year_close') LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.signature);
 EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f.signature);
 END LOOP;
END $$;
COMMIT;
