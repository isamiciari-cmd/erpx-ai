BEGIN;
CREATE FUNCTION public.approve_opening_journal(p_company uuid,p_record uuid,p_expected_version integer,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item public.business_records%ROWTYPE; result jsonb;
BEGIN
 SELECT * INTO item FROM public.business_records WHERE id=p_record AND company_id=p_company AND module='finance_journal' AND data->>'opening_intake'='true' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Opening intake unavailable.' USING ERRCODE='42501'; END IF;
 PERFORM erpx_private.require_financial_access(p_company,NULL,true,true);
 PERFORM erpx_private.require_financial_reviewer(p_company,NULL,item.created_by);
 IF item.version IS DISTINCT FROM p_expected_version OR item.status NOT IN('draft','submitted') THEN RAISE EXCEPTION 'Opening version changed.' USING ERRCODE='40001'; END IF;
 IF length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Opening review reason required.' USING ERRCODE='22023'; END IF;
 INSERT INTO public.financial_opening_reviews(record_id,company_id,approved_by,reason) VALUES(p_record,p_company,auth.uid(),p_reason);
 IF item.status='draft' THEN
   result:=public.save_business_record(p_company,p_record,item.version,to_jsonb(item)||jsonb_build_object('status','submitted'));
   item.version:=(result->>'version')::int;
 END IF;
 result:=public.save_business_record(p_company,p_record,item.version,to_jsonb(item)||jsonb_build_object('status','approved'));
 PERFORM erpx_private.financial_audit(p_company,'opening_approved','business_record',p_record,jsonb_build_object('reason',p_reason));
 RETURN result;
END $$;
CREATE FUNCTION public.post_opening_journal(p_company uuid,p_record uuid,p_expected_version integer,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item public.business_records%ROWTYPE; replay uuid; result jsonb;
BEGIN
 PERFORM erpx_private.require_financial_access(p_company,NULL,true,true);
 replay:=erpx_private.begin_financial_command(p_company,p_request,'opening_post',jsonb_build_object('record',p_record,'version',p_expected_version));
 SELECT * INTO item FROM public.business_records WHERE id=p_record AND company_id=p_company AND data->>'opening_intake'='true' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Opening intake unavailable.' USING ERRCODE='42501'; END IF;
 IF replay IS NOT NULL THEN RETURN to_jsonb(item); END IF;
 IF item.status<>'approved' OR item.version IS DISTINCT FROM p_expected_version OR NOT EXISTS(SELECT FROM public.financial_opening_reviews WHERE record_id=p_record AND approved_by<>item.created_by) THEN
   RAISE EXCEPTION 'Separately approved opening intake required.' USING ERRCODE='42501'; END IF;
 result:=public.save_business_record(p_company,p_record,item.version,to_jsonb(item)||jsonb_build_object('status','posted'));
 PERFORM erpx_private.finish_financial_command(p_company,p_request,p_record);
 RETURN result;
END $$;
CREATE FUNCTION erpx_private.guard_opening_review()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.data->>'opening_intake'='true' AND NEW.status IN('approved','posted') AND NOT EXISTS(
   SELECT FROM public.financial_opening_reviews r WHERE r.record_id=NEW.id AND r.company_id=NEW.company_id AND r.approved_by<>NEW.created_by) THEN
   RAISE EXCEPTION 'Opening intake requires separate review before approval or posting.' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER erpx_opening_dual_review BEFORE INSERT OR UPDATE ON public.business_records FOR EACH ROW EXECUTE FUNCTION erpx_private.guard_opening_review();

CREATE FUNCTION public.read_financial_reconciliation(p_company uuid,p_as_of date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE ar uuid; ap uuid; stock uuid; ar_gl numeric; ar_sub numeric; ap_gl numeric; ap_sub numeric; stock_gl numeric; stock_sub numeric;
  bank_gl numeric:=0; bank_sub numeric:=0; bank_ready boolean:=true; bank_count integer:=0; bank record; statement record; ledger numeric; currency text;
BEGIN
 IF p_as_of IS NULL OR p_as_of>current_date OR NOT public.business_can_access(p_company,'finance_journal',false) THEN RAISE EXCEPTION 'Reconciliation access or date denied.' USING ERRCODE='42501'; END IF;
 ar:=erpx_private.financial_account(p_company,'receivables');ap:=erpx_private.financial_account(p_company,'payables');stock:=erpx_private.financial_account(p_company,'inventory');
 SELECT c.currency INTO currency FROM public.companies c WHERE c.id=p_company;
 SELECT coalesce(sum(l.debit_amount-l.credit_amount) FILTER(WHERE l.account_id=ar),0),coalesce(sum(l.credit_amount-l.debit_amount) FILTER(WHERE l.account_id=ap),0),coalesce(sum(l.debit_amount-l.credit_amount) FILTER(WHERE l.account_id=stock),0)
 INTO ar_gl,ap_gl,stock_gl FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id
 WHERE j.company_id=p_company AND j.status='posted' AND j.entry_date<=p_as_of AND erpx_private.financial_journal_in_scope(p_company,j.branch_id);
 SELECT coalesce(sum(a.outstanding),0) INTO ar_sub FROM public.receivable_aging(p_company,p_as_of,NULL) a;
 SELECT coalesce(sum(a.outstanding),0) INTO ap_sub FROM public.payable_aging(p_company,p_as_of,NULL) a;
 IF p_as_of=current_date THEN
   SELECT coalesce(sum(i.quantity_available*p.cost_price),0) INTO stock_sub FROM public.inventory i JOIN public.products p ON p.id=i.product_id
     JOIN public.warehouses w ON w.id=i.warehouse_id WHERE p.company_id=p_company AND w.company_id=p_company AND erpx_private.financial_journal_in_scope(p_company,w.branch_id);
 ELSE
   SELECT coalesce(sum(CASE WHEN m.movement_type='IN' THEN m.quantity WHEN m.movement_type='OUT' THEN -m.quantity ELSE 0 END*p.cost_price),0)
     INTO stock_sub FROM public.inventory_movements m JOIN public.products p ON p.id=m.product_id JOIN public.warehouses w ON w.id=m.warehouse_id
     WHERE m.company_id=p_company AND (m.movement_date AT TIME ZONE 'UTC')::date<=p_as_of AND erpx_private.financial_journal_in_scope(p_company,w.branch_id);
 END IF;
 FOR bank IN SELECT * FROM public.financial_bank_accounts b WHERE b.company_id=p_company AND b.is_active AND erpx_private.financial_journal_in_scope(p_company,b.branch_id) LOOP
   bank_count:=bank_count+1;
   SELECT coalesce(sum(l.debit_amount-l.credit_amount),0) INTO ledger FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id
     WHERE j.company_id=p_company AND j.status='posted' AND j.entry_date<=p_as_of AND l.account_id=bank.account_id AND j.branch_id IS NOT DISTINCT FROM bank.branch_id;
   bank_gl:=bank_gl+ledger;
   SELECT s.* INTO statement FROM public.bank_statements s WHERE s.bank_account_id=bank.id AND s.status='approved' AND s.ends_on=p_as_of ORDER BY s.ends_on DESC LIMIT 1;
   IF NOT FOUND THEN bank_ready:=false; ELSE bank_sub:=bank_sub+statement.closing_balance; END IF;
 END LOOP;
 RETURN jsonb_build_object('as_of',p_as_of,'currency_code',currency,
   'AR',jsonb_build_object('ledger',ar_gl,'subledger',ar_sub,'difference',ar_gl-ar_sub,'ready',true),
   'AP',jsonb_build_object('ledger',ap_gl,'subledger',ap_sub,'difference',ap_gl-ap_sub,'ready',true),
   'inventory',jsonb_build_object('ledger',stock_gl,'subledger',stock_sub,'difference',stock_gl-stock_sub,'ready',NOT EXISTS(SELECT FROM public.inventory_movements WHERE company_id=p_company AND movement_type='ADJUST' AND (movement_date AT TIME ZONE 'UTC')::date<=p_as_of),'valuation_basis','catalog_standard_cost'),
   'bank',jsonb_build_object('ledger',bank_gl,'subledger',CASE WHEN bank_ready AND bank_count>0 THEN bank_sub END,'difference',CASE WHEN bank_ready AND bank_count>0 THEN bank_gl-bank_sub END,'ready',bank_ready AND bank_count>0));
END $$;
CREATE FUNCTION erpx_private.financial_close_fingerprint(p_company uuid,p_start date,p_end date)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT md5(coalesce(string_agg(j.id::text||':'||l.id::text||':'||l.account_id::text||':'||l.debit_amount::text||':'||l.credit_amount::text,',' ORDER BY j.id,l.id),''))
 FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id WHERE j.company_id=p_company AND j.status='posted' AND j.entry_date BETWEEN p_start AND p_end;
$$;
CREATE FUNCTION public.prepare_financial_year_close(p_company uuid,p_start date,p_end date,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result public.financial_year_closes%ROWTYPE; replay uuid;
BEGIN
 PERFORM erpx_private.require_financial_access(p_company,NULL,true,true);
 IF NOT public.user_has_permission('finance.periods') THEN RAISE EXCEPTION 'Financial period administration required.' USING ERRCODE='42501'; END IF;
 IF p_start IS NULL OR p_end IS NULL OR p_end>current_date OR (p_start+interval '1 year'-interval '1 day')::date<>p_end THEN RAISE EXCEPTION 'A complete fiscal year ending on or before today is required.' USING ERRCODE='22023'; END IF;
 replay:=erpx_private.begin_financial_command(p_company,p_request,'year_close_prepare',jsonb_build_object('start',p_start,'end',p_end));
 IF replay IS NOT NULL THEN RETURN(SELECT to_jsonb(c) FROM public.financial_year_closes c WHERE id=replay); END IF;
 IF EXISTS(SELECT FROM public.financial_year_closes WHERE company_id=p_company AND starts_on<=p_end AND ends_on>=p_start) THEN RAISE EXCEPTION 'Financial close periods must not overlap.' USING ERRCODE='23514'; END IF;
 INSERT INTO public.financial_year_closes(company_id,starts_on,ends_on,currency_code,created_by,request_id)
 SELECT p_company,p_start,p_end,currency,auth.uid(),p_request FROM public.companies WHERE id=p_company RETURNING * INTO result;
 PERFORM erpx_private.finish_financial_command(p_company,p_request,result.id);
 PERFORM erpx_private.financial_audit(p_company,'financial_year_close_prepared','financial_year_close',result.id,jsonb_build_object('starts_on',p_start,'ends_on',p_end));
 RETURN to_jsonb(result);
END $$;
CREATE FUNCTION public.approve_financial_year_close(p_company uuid,p_close uuid,p_version integer,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result public.financial_year_closes%ROWTYPE;
BEGIN
 PERFORM erpx_private.require_financial_access(p_company,NULL,true,true);
 SELECT * INTO result FROM public.financial_year_closes WHERE id=p_close AND company_id=p_company FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Financial close unavailable.' USING ERRCODE='42501'; END IF;
 PERFORM erpx_private.require_financial_reviewer(p_company,NULL,result.created_by);
 IF NOT public.user_has_permission('finance.periods') OR result.version<>p_version OR result.status<>'draft' OR length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 250 THEN
   RAISE EXCEPTION 'Fresh draft, period authority and review reason required.' USING ERRCODE='40001'; END IF;
 UPDATE public.financial_year_closes SET status='approved',version=version+1,approved_by=auth.uid(),approved_fingerprint=erpx_private.financial_close_fingerprint(p_company,starts_on,ends_on) WHERE id=p_close RETURNING * INTO result;
 PERFORM erpx_private.financial_audit(p_company,'financial_year_close_approved','financial_year_close',p_close,jsonb_build_object('reason',p_reason));
 RETURN to_jsonb(result);
END $$;
CREATE FUNCTION public.post_financial_year_close(p_company uuid,p_close uuid,p_version integer,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result public.financial_year_closes%ROWTYPE; replay uuid; reconciliation jsonb; control jsonb; retained uuid; amount numeric; net numeric:=0; row record; lines jsonb:='[]'; journal uuid;
BEGIN
 PERFORM erpx_private.require_financial_access(p_company,NULL,true,true);
 IF NOT public.user_has_permission('finance.periods') THEN RAISE EXCEPTION 'Period authority required.' USING ERRCODE='42501'; END IF;
 -- Same exclusive lock as set_financial_period: no new posting can race a successful close.
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company::text,67201));
 replay:=erpx_private.begin_financial_command(p_company,p_request,'year_close_post',jsonb_build_object('close',p_close,'version',p_version));
 SELECT * INTO result FROM public.financial_year_closes WHERE id=p_close AND company_id=p_company FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Financial close unavailable.' USING ERRCODE='42501'; END IF;
 IF replay IS NOT NULL THEN RETURN to_jsonb(result); END IF;
 IF result.status<>'approved' OR result.version<>p_version OR result.approved_by IS NULL OR result.approved_by=result.created_by
   OR result.approved_fingerprint IS DISTINCT FROM erpx_private.financial_close_fingerprint(p_company,result.starts_on,result.ends_on) THEN
   RAISE EXCEPTION 'Separately reviewed, unchanged financial year required.' USING ERRCODE='40001'; END IF;
 IF EXISTS(SELECT FROM public.business_records WHERE company_id=p_company AND module='finance_journal' AND status IN('draft','submitted','approved') AND record_date BETWEEN result.starts_on AND result.ends_on)
   OR EXISTS(SELECT FROM public.supplier_bills WHERE company_id=p_company AND status IN('draft','submitted','approved') AND invoice_date BETWEEN result.starts_on AND result.ends_on)
   OR EXISTS(SELECT FROM public.journal_entries WHERE company_id=p_company AND status<>'posted' AND entry_date BETWEEN result.starts_on AND result.ends_on) THEN
   RAISE EXCEPTION 'Resolve pending financial source documents before closing.' USING ERRCODE='55000'; END IF;
 reconciliation:=public.read_financial_reconciliation(p_company,result.ends_on);
 FOR control IN SELECT value FROM jsonb_each(reconciliation) WHERE key IN('AR','AP','inventory','bank') LOOP
   IF control->>'ready' IS DISTINCT FROM 'true' OR (control->>'difference')::numeric IS DISTINCT FROM 0::numeric THEN
     RAISE EXCEPTION 'All subledger controls must reconcile before annual closing.' USING ERRCODE='23514'; END IF;
 END LOOP;
 retained:=erpx_private.financial_account(p_company,'retained_earnings');
 FOR row IN SELECT a.id,sum(l.debit_amount-l.credit_amount) balance FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id
   JOIN public.chart_of_accounts a ON a.id=l.account_id WHERE j.company_id=p_company AND j.status='posted' AND j.entry_date BETWEEN result.starts_on AND result.ends_on AND a.account_type IN('revenue','income','expense') GROUP BY a.id ORDER BY a.id LOOP
   amount:=row.balance;net:=net+amount;
   IF amount<>0 THEN lines:=lines||jsonb_build_array(jsonb_build_object('account_id',row.id,'debit',greatest(-amount,0),'credit',greatest(amount,0))); END IF;
 END LOOP;
 IF net<>0 THEN lines:=lines||jsonb_build_array(jsonb_build_object('account_id',retained,'debit',greatest(net,0),'credit',greatest(-net,0))); END IF;
 IF jsonb_array_length(lines)>0 THEN journal:=erpx_private.write_financial_journal(p_company,NULL,result.ends_on,'FYCLOSE-'||result.id,'Fiscal year close',lines); END IF;
 -- Locks existing subperiods too; no overlapping period is inserted over them.
 IF NOT EXISTS(SELECT FROM public.financial_periods WHERE company_id=p_company AND starts_on=result.starts_on AND ends_on=result.ends_on) THEN
   IF EXISTS(SELECT FROM public.financial_periods WHERE company_id=p_company AND starts_on<=result.ends_on AND ends_on>=result.starts_on) THEN
     RAISE EXCEPTION 'Define a non-overlapping annual period before posting the annual close.' USING ERRCODE='23514'; END IF;
   INSERT INTO public.financial_periods(company_id,starts_on,ends_on,locked) VALUES(p_company,result.starts_on,result.ends_on,true);
 ELSE UPDATE public.financial_periods SET locked=true WHERE company_id=p_company AND starts_on=result.starts_on AND ends_on=result.ends_on; END IF;
 UPDATE public.financial_year_closes SET status='posted',version=version+1,journal_id=journal WHERE id=p_close RETURNING * INTO result;
 PERFORM erpx_private.finish_financial_command(p_company,p_request,p_close);
 PERFORM erpx_private.financial_audit(p_company,'financial_year_closed','financial_year_close',p_close,jsonb_build_object('journal_id',journal,'retained_earnings_credit',-net,'request_id',p_request));
 RETURN to_jsonb(result);
END $$;

CREATE FUNCTION public.financial_workspace(p_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor_branch uuid;
BEGIN
 SELECT branch_id INTO actor_branch FROM public.users WHERE id=auth.uid() AND company_id=p_company;
 PERFORM erpx_private.require_financial_access(p_company,actor_branch,false);
 RETURN jsonb_build_object(
 'policy',(SELECT to_jsonb(p) FROM public.financial_policies p WHERE p.company_id=p_company),
 'mappings',coalesce((SELECT jsonb_agg(to_jsonb(m)) FROM public.financial_account_mappings m WHERE m.company_id=p_company),'[]'),
 'accounts',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.account_code) FROM public.chart_of_accounts a WHERE a.company_id=p_company),'[]'),
 'suppliers',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'company_name',s.company_name,'supplier_code',s.supplier_code)) FROM public.suppliers s WHERE s.company_id=p_company AND s.status='active'),'[]'),
 'products',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'product_name',p.product_name,'sku',p.sku,'cost_price',p.cost_price)) FROM public.products p WHERE p.company_id=p_company AND p.is_active AND p.track_inventory),'[]'),
 'warehouses',coalesce((SELECT jsonb_agg(to_jsonb(w)) FROM public.warehouses w WHERE w.company_id=p_company AND w.is_active AND(actor_branch IS NULL OR w.branch_id=actor_branch)),'[]'),
 'bills',coalesce((SELECT jsonb_agg(to_jsonb(b) ORDER BY b.invoice_date DESC,b.id) FROM public.supplier_bills b WHERE b.company_id=p_company AND erpx_private.financial_journal_in_scope(p_company,b.branch_id)),'[]'),
 'bank_accounts',coalesce((SELECT jsonb_agg(to_jsonb(b)) FROM public.financial_bank_accounts b WHERE b.company_id=p_company AND erpx_private.financial_journal_in_scope(p_company,b.branch_id)),'[]'),
 'statements',coalesce((SELECT jsonb_agg(to_jsonb(s)) FROM public.bank_statements s WHERE s.company_id=p_company AND erpx_private.financial_journal_in_scope(p_company,s.branch_id)),'[]'),
 'statement_lines',coalesce((SELECT jsonb_agg(to_jsonb(l)||jsonb_build_object('matched_amount',(SELECT coalesce(sum(m.amount),0) FROM public.bank_statement_matches m WHERE m.statement_line_id=l.id))) FROM public.bank_statement_lines l JOIN public.bank_statements s ON s.id=l.statement_id WHERE s.company_id=p_company AND erpx_private.financial_journal_in_scope(p_company,s.branch_id)),'[]'),
 'bank_journal_lines',coalesce((SELECT jsonb_agg(jsonb_build_object('id',l.id,'journal_entry_id',j.id,'entry_date',j.entry_date,'entry_number',j.entry_number,'account_id',l.account_id,'amount',l.debit_amount-l.credit_amount,'matched_amount',(SELECT coalesce(sum(m.amount),0) FROM public.bank_statement_matches m WHERE m.journal_line_id=l.id)))
   FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id JOIN public.financial_bank_accounts b ON b.account_id=l.account_id AND b.company_id=j.company_id
   WHERE j.company_id=p_company AND j.status='posted' AND j.branch_id IS NOT DISTINCT FROM b.branch_id AND erpx_private.financial_journal_in_scope(p_company,j.branch_id)),'[]'),
 'closes',coalesce((SELECT jsonb_agg(to_jsonb(c)) FROM public.financial_year_closes c WHERE c.company_id=p_company AND actor_branch IS NULL),'[]'))
 ||jsonb_build_object(
 'customers',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'company_name',c.company_name,'customer_code',c.customer_code)) FROM public.customers c WHERE c.company_id=p_company AND c.status='active'),'[]'),
 'receivable_invoices',coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'customer_id',i.customer_id,'invoice_number',i.invoice_number,'issue_date',i.issue_date,'due_date',i.due_date,'currency_code',i.currency_code,'amount_due',i.amount_due,'status',i.status))
   FROM public.invoices i JOIN public.journal_entries j ON j.company_id=i.company_id AND j.entry_number='INV-'||i.id AND j.status='posted' WHERE i.company_id=p_company AND erpx_private.financial_journal_in_scope(p_company,j.branch_id)),'[]'),
 'customer_receipts',coalesce((SELECT jsonb_agg(to_jsonb(r)||jsonb_build_object('remaining_advance',r.unapplied_amount-(SELECT coalesce(sum(a.amount),0) FROM public.customer_advance_applications a WHERE a.receipt_id=r.id))) FROM public.customer_receipts r WHERE r.company_id=p_company AND erpx_private.financial_journal_in_scope(p_company,r.branch_id)),'[]'));
END $$;
REVOKE ALL ON FUNCTION erpx_private.guard_opening_review(),erpx_private.financial_close_fingerprint(uuid,date,date) FROM PUBLIC,anon,authenticated;
DO $$ DECLARE f record; BEGIN
 FOR f IN SELECT p.oid::regprocedure signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
 AND p.proname IN('approve_opening_journal','post_opening_journal','read_financial_reconciliation','prepare_financial_year_close','approve_financial_year_close','post_financial_year_close','financial_workspace') LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.signature);
 EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f.signature);
 END LOOP;
END $$;
COMMIT;
