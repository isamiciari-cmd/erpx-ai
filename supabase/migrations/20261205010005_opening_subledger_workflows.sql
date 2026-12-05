BEGIN;
-- Source identity is stronger than request replay: unmatching a fee cannot authorize a second fee journal.
CREATE UNIQUE INDEX bank_fee_one_source ON public.financial_command_requests(company_id,(payload->>'line')) WHERE kind='bank_fee';
CREATE FUNCTION erpx_private.guard_supplier_nonrecoverable_tax()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.status='posted' AND OLD.status<>'posted' AND NEW.vat_amount>0 AND EXISTS(
   SELECT FROM public.financial_policies p WHERE p.company_id=NEW.company_id AND p.policy->>'recoverable_input_vat'='false') THEN
   RAISE EXCEPTION 'Nonrecoverable input VAT requires an approved capitalization or expense policy before supplier posting.' USING ERRCODE='22023'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER erpx_supplier_tax_capitalization BEFORE UPDATE OF status ON public.supplier_bills FOR EACH ROW EXECUTE FUNCTION erpx_private.guard_supplier_nonrecoverable_tax();

CREATE TABLE public.financial_opening_intakes (
 record_id uuid PRIMARY KEY REFERENCES public.business_records(id),company_id uuid NOT NULL REFERENCES public.companies(id),
 request_id uuid NOT NULL,schedules jsonb NOT NULL,created_by uuid NOT NULL REFERENCES public.users(id),UNIQUE(company_id,request_id)
);
CREATE TABLE public.financial_opening_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),record_id uuid NOT NULL REFERENCES public.financial_opening_intakes(record_id),
 company_id uuid NOT NULL REFERENCES public.companies(id),kind text NOT NULL CHECK(kind IN('customer','supplier','inventory')),
 entity_id uuid NOT NULL,warehouse_id uuid REFERENCES public.warehouses(id),quantity integer,unit_cost numeric(18,2),
 amount numeric(18,2) NOT NULL CHECK(amount>0),due_date date,reference text NOT NULL,
 CHECK((kind='inventory' AND warehouse_id IS NOT NULL AND quantity>0 AND unit_cost>0 AND amount=quantity*unit_cost)
   OR(kind IN('customer','supplier') AND warehouse_id IS NULL AND quantity IS NULL AND unit_cost IS NULL AND due_date IS NOT NULL))
);
CREATE TABLE public.financial_opening_settlements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES public.companies(id),
 item_id uuid NOT NULL REFERENCES public.financial_opening_items(id),bank_account_id uuid NOT NULL REFERENCES public.financial_bank_accounts(id),
 amount numeric(18,2) NOT NULL CHECK(amount>0),settlement_date date NOT NULL,reference text NOT NULL,
 journal_id uuid NOT NULL UNIQUE REFERENCES public.journal_entries(id),request_id uuid NOT NULL,created_by uuid NOT NULL REFERENCES public.users(id),
 UNIQUE(company_id,request_id)
);
CREATE INDEX opening_item_scope ON public.financial_opening_items(company_id,kind,entity_id);
CREATE INDEX opening_settlement_item ON public.financial_opening_settlements(item_id,settlement_date);
DO $$ DECLARE name text; BEGIN
 FOREACH name IN ARRAY ARRAY['financial_opening_intakes','financial_opening_items','financial_opening_settlements'] LOOP
   EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',name);
   EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',name);
   EXECUTE format('GRANT SELECT ON public.%I TO authenticated',name);
   EXECUTE format('CREATE POLICY financial_read ON public.%I FOR SELECT TO authenticated USING(erpx_private.financial_journal_in_scope(company_id,NULL))',name);
 END LOOP;
END $$;

CREATE FUNCTION erpx_private.validate_opening_schedules(p_company uuid,p_date date,p_lines jsonb,p_schedules jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ar uuid; ap uuid; stock uuid; ar_control numeric; ap_control numeric; stock_control numeric;
 ar_total numeric:=0;ap_total numeric:=0;stock_total numeric:=0; item jsonb; normalized jsonb:='[]'; amount numeric; quantity numeric; cost numeric;
 kind text; entity uuid; warehouse uuid; due date; reference text; position integer:=0;
BEGIN
 IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_typeof(p_schedules) IS DISTINCT FROM 'array'
   OR jsonb_array_length(p_schedules)>2000 THEN RAISE EXCEPTION 'Opening account lines and schedule array required.' USING ERRCODE='22023'; END IF;
 SELECT m.account_id INTO ar FROM public.financial_account_mappings m WHERE m.company_id=p_company AND m.mapping_key='receivables';
 SELECT m.account_id INTO ap FROM public.financial_account_mappings m WHERE m.company_id=p_company AND m.mapping_key='payables';
 SELECT m.account_id INTO stock FROM public.financial_account_mappings m WHERE m.company_id=p_company AND m.mapping_key='inventory';
 ar:=coalesce(ar,(SELECT a.id FROM public.chart_of_accounts a WHERE a.company_id=p_company AND a.account_code='ERPX-AR'));
 stock:=coalesce(stock,(SELECT a.id FROM public.chart_of_accounts a WHERE a.company_id=p_company AND a.account_code='ERPX-POS-STOCK'));
 IF EXISTS(SELECT FROM jsonb_array_elements(p_lines) line JOIN public.chart_of_accounts a ON a.id=(line->>'account_id')::uuid
   WHERE a.company_id=p_company AND ((a.account_code='ERPX-AR' AND a.id IS DISTINCT FROM ar) OR(a.account_code='ERPX-POS-STOCK' AND a.id IS DISTINCT FROM stock))
   AND coalesce((line->>'debit')::numeric,0)<>coalesce((line->>'credit')::numeric,0)) THEN
   RAISE EXCEPTION 'Use the configured opening control accounts, not obsolete operational controls.' USING ERRCODE='22023'; END IF;
 SELECT coalesce(sum((line->>'debit')::numeric-(line->>'credit')::numeric) FILTER(WHERE(line->>'account_id')::uuid=ar),0),
   coalesce(sum((line->>'credit')::numeric-(line->>'debit')::numeric) FILTER(WHERE(line->>'account_id')::uuid=ap),0),
   coalesce(sum((line->>'debit')::numeric-(line->>'credit')::numeric) FILTER(WHERE(line->>'account_id')::uuid=stock),0)
 INTO ar_control,ap_control,stock_control FROM jsonb_array_elements(p_lines) line;
 FOR item IN SELECT value FROM jsonb_array_elements(p_schedules) LOOP
   position:=position+1;kind:=item->>'kind';entity:=(item->>'entity_id')::uuid;
   amount:=erpx_private.financial_money((item->>'amount')::numeric,true);warehouse:=NULL;quantity:=NULL;cost:=NULL;due:=NULL;
   reference:=coalesce(nullif(btrim(item->>'reference'),''),'OPENING-'||position);
   IF length(reference)>100 THEN RAISE EXCEPTION 'Opening reference too long.' USING ERRCODE='22023'; END IF;
   IF kind='customer' THEN
     IF ar IS NULL OR NOT EXISTS(SELECT FROM public.customers WHERE id=entity AND company_id=p_company AND status='active') THEN RAISE EXCEPTION 'Active company customer and AR mapping required.' USING ERRCODE='22023'; END IF;
     due:=coalesce((item->>'due_date')::date,p_date);ar_total:=ar_total+amount;
   ELSIF kind='supplier' THEN
     IF ap IS NULL OR NOT EXISTS(SELECT FROM public.suppliers WHERE id=entity AND company_id=p_company AND status='active') THEN RAISE EXCEPTION 'Active company supplier and AP mapping required.' USING ERRCODE='22023'; END IF;
     due:=coalesce((item->>'due_date')::date,p_date);ap_total:=ap_total+amount;
   ELSIF kind='inventory' THEN
     warehouse:=(item->>'warehouse_id')::uuid;quantity:=(item->>'quantity')::numeric;cost:=erpx_private.financial_money((item->>'unit_cost')::numeric,true);
     IF stock IS NULL OR quantity IS NULL OR quantity<>trunc(quantity) OR quantity<=0 OR quantity>1000000 OR amount<>quantity*cost
       OR NOT EXISTS(SELECT FROM public.products WHERE id=entity AND company_id=p_company AND is_active AND coalesce(track_inventory,true) AND cost_price=cost)
       OR NOT EXISTS(SELECT FROM public.warehouses WHERE id=warehouse AND company_id=p_company AND is_active AND branch_id IS NULL) THEN
       RAISE EXCEPTION 'Company-wide active warehouse, inventory product and matching standard-cost opening quantity required.' USING ERRCODE='22023'; END IF;
     stock_total:=stock_total+amount;
   ELSE RAISE EXCEPTION 'Unsupported opening schedule kind.' USING ERRCODE='22023'; END IF;
   normalized:=normalized||jsonb_build_array(jsonb_build_object('kind',kind,'entity_id',entity,'warehouse_id',warehouse,'quantity',quantity,'unit_cost',cost,'amount',amount,'due_date',due,'reference',reference));
 END LOOP;
 IF ar_control<>ar_total OR ap_control<>ap_total OR stock_control<>stock_total THEN
   RAISE EXCEPTION 'Opening AR, AP and inventory control balances must match their detailed schedules.' USING ERRCODE='23514'; END IF;
 RETURN normalized;
END $$;

ALTER FUNCTION public.prepare_opening_journal(uuid,date,uuid,jsonb) SET SCHEMA erpx_private;
ALTER FUNCTION erpx_private.prepare_opening_journal(uuid,date,uuid,jsonb) RENAME TO legacy_prepare_opening_journal;
REVOKE ALL ON FUNCTION erpx_private.legacy_prepare_opening_journal(uuid,date,uuid,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION erpx_private.prepare_opening_intake(p_company uuid,p_date date,p_request uuid,p_lines jsonb,p_schedules jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE replay uuid; result jsonb; normalized jsonb;
BEGIN
 PERFORM erpx_private.require_financial_access(p_company,NULL,true,true);
 replay:=erpx_private.begin_financial_command(p_company,p_request,'opening_intake',jsonb_build_object('date',p_date,'lines',p_lines,'schedules',p_schedules));
 IF replay IS NOT NULL THEN RETURN(SELECT to_jsonb(r) FROM public.business_records r WHERE r.id=replay AND r.company_id=p_company); END IF;
 normalized:=erpx_private.validate_opening_schedules(p_company,p_date,p_lines,p_schedules);
 result:=erpx_private.legacy_prepare_opening_journal(p_company,p_date,p_request,p_lines);
 IF result->>'status'<>'draft' THEN RAISE EXCEPTION 'Existing finalized opening evidence cannot acquire new schedules.' USING ERRCODE='55000'; END IF;
 INSERT INTO public.financial_opening_intakes(record_id,company_id,request_id,schedules,created_by) VALUES((result->>'id')::uuid,p_company,p_request,normalized,auth.uid());
 INSERT INTO public.financial_opening_items(record_id,company_id,kind,entity_id,warehouse_id,quantity,unit_cost,amount,due_date,reference)
   SELECT(result->>'id')::uuid,p_company,value->>'kind',(value->>'entity_id')::uuid,(value->>'warehouse_id')::uuid,
     (value->>'quantity')::integer,(value->>'unit_cost')::numeric,(value->>'amount')::numeric,(value->>'due_date')::date,value->>'reference' FROM jsonb_array_elements(normalized);
 PERFORM erpx_private.finish_financial_command(p_company,p_request,(result->>'id')::uuid);
 PERFORM erpx_private.financial_audit(p_company,'opening_schedules_prepared','business_record',(result->>'id')::uuid,jsonb_build_object('items',jsonb_array_length(normalized),'request_id',p_request));
 RETURN result;
END $$;
CREATE FUNCTION public.prepare_opening_journal(p_company uuid,p_date date,p_request uuid,p_lines jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT erpx_private.prepare_opening_intake(p_company,p_date,p_request,p_lines,'[]'::jsonb);
$$;
CREATE FUNCTION public.prepare_financial_opening(p_company uuid,p_date date,p_request uuid,p_lines jsonb,p_schedules jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT erpx_private.prepare_opening_intake(p_company,p_date,p_request,p_lines,p_schedules);
$$;
CREATE FUNCTION erpx_private.guard_opening_control_schedules()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE schedules jsonb;
BEGIN
 IF NEW.data->>'opening_intake'='true' AND NEW.status IN('approved','posted') THEN
   SELECT i.schedules INTO schedules FROM public.financial_opening_intakes i WHERE i.record_id=NEW.id AND i.company_id=NEW.company_id;
   PERFORM erpx_private.validate_opening_schedules(NEW.company_id,NEW.record_date,NEW.data->'lines',coalesce(schedules,'[]'));
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER erpx_opening_control_schedules BEFORE INSERT OR UPDATE ON public.business_records FOR EACH ROW EXECUTE FUNCTION erpx_private.guard_opening_control_schedules();
CREATE FUNCTION erpx_private.post_opening_inventory()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item public.financial_opening_items%ROWTYPE; current_quantity integer;
BEGIN
 IF NEW.data->>'opening_intake'='true' AND NEW.status='posted' AND OLD.status<>'posted' THEN
   FOR item IN SELECT * FROM public.financial_opening_items WHERE record_id=NEW.id AND kind='inventory' ORDER BY entity_id,warehouse_id,id LOOP
     PERFORM 1 FROM public.products WHERE id=item.entity_id AND company_id=NEW.company_id AND is_active AND cost_price=item.unit_cost FOR UPDATE;
     IF NOT FOUND THEN RAISE EXCEPTION 'Opening inventory cost changed; review required.' USING ERRCODE='40001'; END IF;
     INSERT INTO public.inventory(product_id,warehouse_id,quantity_available,quantity_reserved,quantity_on_order,created_at,updated_at)
       VALUES(item.entity_id,item.warehouse_id,0,0,0,now(),now()) ON CONFLICT(product_id,warehouse_id) DO NOTHING;
     SELECT quantity_available INTO current_quantity FROM public.inventory WHERE product_id=item.entity_id AND warehouse_id=item.warehouse_id FOR UPDATE;
     IF current_quantity<>0 OR EXISTS(SELECT FROM public.inventory_movements WHERE product_id=item.entity_id AND warehouse_id=item.warehouse_id) THEN
       RAISE EXCEPTION 'Opening stock requires a warehouse/product without prior movements or on-hand quantity.' USING ERRCODE='23514'; END IF;
     UPDATE public.inventory SET quantity_available=item.quantity,updated_at=now() WHERE product_id=item.entity_id AND warehouse_id=item.warehouse_id;
     INSERT INTO public.inventory_movements(company_id,product_id,warehouse_id,movement_number,movement_date,movement_type,quantity,reference_type,reference_id,notes,performed_by,created_by)
       VALUES(NEW.company_id,item.entity_id,item.warehouse_id,'OPEN-'||item.id,NEW.record_date::timestamp AT TIME ZONE 'UTC','IN',item.quantity,'financial_opening',item.id,item.reference,auth.uid(),auth.uid());
   END LOOP;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER erpx_post_opening_inventory AFTER UPDATE OF status ON public.business_records FOR EACH ROW EXECUTE FUNCTION erpx_private.post_opening_inventory();

CREATE FUNCTION public.settle_financial_opening(p_company uuid,p_item uuid,p_bank_account uuid,p_amount numeric,p_date date,p_reference text,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item public.financial_opening_items%ROWTYPE; record public.business_records%ROWTYPE; bank public.financial_bank_accounts%ROWTYPE;
 result public.financial_opening_settlements%ROWTYPE; replay uuid; used numeric; journal uuid; account uuid;
BEGIN
 PERFORM erpx_private.require_financial_access(p_company,NULL,true,true);
 replay:=erpx_private.begin_financial_command(p_company,p_request,'opening_settlement',jsonb_build_object('item',p_item,'bank',p_bank_account,'amount',p_amount,'date',p_date,'reference',p_reference));
 SELECT * INTO item FROM public.financial_opening_items WHERE id=p_item AND company_id=p_company FOR UPDATE;
 IF NOT FOUND OR item.kind NOT IN('customer','supplier') THEN RAISE EXCEPTION 'Opening receivable or payable unavailable.' USING ERRCODE='42501'; END IF;
 IF replay IS NOT NULL THEN RETURN(SELECT to_jsonb(s) FROM public.financial_opening_settlements s WHERE id=replay); END IF;
 SELECT * INTO record FROM public.business_records WHERE id=item.record_id AND company_id=p_company AND status='posted';
 IF NOT FOUND THEN RAISE EXCEPTION 'Post the reviewed opening intake before settlement.' USING ERRCODE='42501'; END IF;
 SELECT * INTO bank FROM public.financial_bank_accounts WHERE id=p_bank_account AND company_id=p_company AND branch_id IS NULL AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Company-wide active bank register required.' USING ERRCODE='42501'; END IF;
 IF item.kind='supplier' AND EXISTS(SELECT FROM public.financial_opening_reviews WHERE record_id=item.record_id AND approved_by=auth.uid()) THEN
   RAISE EXCEPTION 'Opening supplier approval and payment require separate operators.' USING ERRCODE='42501'; END IF;
 PERFORM erpx_private.financial_money(p_amount,true);
 IF p_date IS NULL OR p_date<record.record_date OR p_date>current_date OR length(btrim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Valid settlement date and reference required.' USING ERRCODE='22023'; END IF;
 SELECT coalesce(sum(s.amount),0) INTO used FROM public.financial_opening_settlements s WHERE s.item_id=p_item;
 IF p_amount>item.amount-used THEN RAISE EXCEPTION 'Opening settlement exceeds outstanding amount.' USING ERRCODE='22023'; END IF;
 account:=erpx_private.financial_account(p_company,CASE WHEN item.kind='customer' THEN 'receivables' ELSE 'payables' END);
 journal:=erpx_private.write_financial_journal(p_company,NULL,p_date,'OPSET-'||p_request,'Opening '||item.kind||' settlement '||p_reference,
   CASE WHEN item.kind='customer' THEN jsonb_build_array(jsonb_build_object('account_id',bank.account_id,'debit',p_amount,'credit',0),jsonb_build_object('account_id',account,'debit',0,'credit',p_amount))
   ELSE jsonb_build_array(jsonb_build_object('account_id',account,'debit',p_amount,'credit',0),jsonb_build_object('account_id',bank.account_id,'debit',0,'credit',p_amount)) END);
 INSERT INTO public.financial_opening_settlements(company_id,item_id,bank_account_id,amount,settlement_date,reference,journal_id,request_id,created_by)
   VALUES(p_company,p_item,p_bank_account,p_amount,p_date,p_reference,journal,p_request,auth.uid()) RETURNING * INTO result;
 PERFORM erpx_private.finish_financial_command(p_company,p_request,result.id);
 PERFORM erpx_private.financial_audit(p_company,'opening_'||item.kind||'_settled','financial_opening_item',p_item,jsonb_build_object('settlement_id',result.id,'amount',p_amount,'remaining',item.amount-used-p_amount));
 RETURN to_jsonb(result);
END $$;
CREATE FUNCTION erpx_private.opening_outstanding(p_company uuid,p_as_of date,p_kind text)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(sum(i.amount-coalesce(s.amount,0)),0) FROM public.financial_opening_items i JOIN public.business_records r ON r.id=i.record_id AND r.status='posted' AND r.record_date<=p_as_of
 LEFT JOIN LATERAL(SELECT sum(x.amount) amount FROM public.financial_opening_settlements x WHERE x.item_id=i.id AND x.settlement_date<=p_as_of) s ON true
 WHERE i.company_id=p_company AND i.kind=p_kind AND erpx_private.financial_journal_in_scope(p_company,NULL);
$$;
CREATE FUNCTION public.opening_balance_aging(p_company uuid,p_as_of date,p_kind text DEFAULT NULL,p_entity uuid DEFAULT NULL)
RETURNS TABLE(item_id uuid,reference text,kind text,entity_id uuid,due_date date,outstanding numeric,overdue_days integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_as_of IS NULL OR p_as_of>current_date OR(p_kind IS NOT NULL AND p_kind NOT IN('customer','supplier'))
   OR NOT public.business_can_access(p_company,'finance_journal',false) THEN RAISE EXCEPTION 'Opening aging access or date denied.' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT i.id,i.reference,i.kind,i.entity_id,i.due_date,i.amount-coalesce(s.amount,0),greatest(0,p_as_of-i.due_date)
 FROM public.financial_opening_items i JOIN public.business_records r ON r.id=i.record_id AND r.status='posted' AND r.record_date<=p_as_of
 LEFT JOIN LATERAL(SELECT sum(x.amount) amount FROM public.financial_opening_settlements x WHERE x.item_id=i.id AND x.settlement_date<=p_as_of) s ON true
 WHERE i.company_id=p_company AND i.kind IN('customer','supplier') AND(p_kind IS NULL OR i.kind=p_kind) AND(p_entity IS NULL OR i.entity_id=p_entity)
   AND i.amount-coalesce(s.amount,0)>0 AND erpx_private.financial_journal_in_scope(p_company,NULL) ORDER BY i.due_date,i.id;
END $$;

CREATE FUNCTION erpx_private.merge_opening_statement(p_company uuid,p_entity uuid,p_as_of date,p_kind text,p_base jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE entries jsonb; total numeric;
BEGIN
 WITH movements AS(
 SELECT(value->>'date')::date date,value->>'reference' reference,value->>'kind' kind,(value->>'document_id')::uuid document_id,(value->>'debit')::numeric debit,(value->>'credit')::numeric credit FROM jsonb_array_elements(p_base->'entries')
 UNION ALL SELECT r.record_date,i.reference,'opening',i.id,CASE WHEN p_kind='customer' THEN i.amount ELSE 0 END,CASE WHEN p_kind='supplier' THEN i.amount ELSE 0 END
 FROM public.financial_opening_items i JOIN public.business_records r ON r.id=i.record_id WHERE i.company_id=p_company AND i.kind=p_kind AND i.entity_id=p_entity AND r.status='posted' AND r.record_date<=p_as_of AND erpx_private.financial_journal_in_scope(p_company,NULL)
 UNION ALL SELECT s.settlement_date,s.reference,CASE WHEN p_kind='customer' THEN 'receipt' ELSE 'payment' END,s.id,CASE WHEN p_kind='supplier' THEN s.amount ELSE 0 END,CASE WHEN p_kind='customer' THEN s.amount ELSE 0 END
 FROM public.financial_opening_settlements s JOIN public.financial_opening_items i ON i.id=s.item_id WHERE i.company_id=p_company AND i.kind=p_kind AND i.entity_id=p_entity AND s.settlement_date<=p_as_of AND erpx_private.financial_journal_in_scope(p_company,NULL)
 ),running AS(SELECT *,sum(CASE WHEN p_kind='customer' THEN debit-credit ELSE credit-debit END) OVER(ORDER BY date,kind,document_id) balance FROM movements)
 SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY date,kind,document_id),'[]'),coalesce(sum(CASE WHEN p_kind='customer' THEN debit-credit ELSE credit-debit END),0) INTO entries,total FROM running r;
 RETURN p_base||jsonb_build_object('entries',entries,'balance',total);
END $$;
ALTER FUNCTION public.customer_statement(uuid,uuid,date) SET SCHEMA erpx_private;
ALTER FUNCTION erpx_private.customer_statement(uuid,uuid,date) RENAME TO customer_statement_without_opening;
ALTER FUNCTION public.supplier_statement(uuid,uuid,date) SET SCHEMA erpx_private;
ALTER FUNCTION erpx_private.supplier_statement(uuid,uuid,date) RENAME TO supplier_statement_without_opening;
REVOKE ALL ON FUNCTION erpx_private.customer_statement_without_opening(uuid,uuid,date),erpx_private.supplier_statement_without_opening(uuid,uuid,date) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.customer_statement(p_company uuid,p_customer uuid,p_as_of date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT erpx_private.merge_opening_statement(p_company,p_customer,p_as_of,'customer',erpx_private.customer_statement_without_opening(p_company,p_customer,p_as_of));
$$;
CREATE FUNCTION public.supplier_statement(p_company uuid,p_supplier uuid,p_as_of date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT erpx_private.merge_opening_statement(p_company,p_supplier,p_as_of,'supplier',erpx_private.supplier_statement_without_opening(p_company,p_supplier,p_as_of));
$$;
DO $$ DECLARE definition text; needle text; BEGIN
 definition:=pg_get_functiondef('public.read_financial_reconciliation(uuid,date)'::regprocedure);
 needle:=' RETURN jsonb_build_object(''as_of'',p_as_of';
 IF position(needle IN definition)=0 THEN RAISE EXCEPTION 'Unrecognized reconciliation return.'; END IF;
 definition:=replace(definition,needle,' ar_sub:=ar_sub+erpx_private.opening_outstanding(p_company,p_as_of,''customer''); ap_sub:=ap_sub+erpx_private.opening_outstanding(p_company,p_as_of,''supplier'');'||chr(10)||needle);
 EXECUTE definition;
 definition:=pg_get_functiondef('public.preview_receivable_control(uuid,date)'::regprocedure);
 needle:=' account:=erpx_private.operational_financial_account';
 IF position(needle IN definition)=0 THEN RAISE EXCEPTION 'Unrecognized receivable control resolver.'; END IF;
 definition:=replace(definition,needle,' subledger:=subledger+erpx_private.opening_outstanding(p_company,p_as_of,''customer'');'||chr(10)||needle);
 EXECUTE definition;
 definition:=pg_get_functiondef('public.financial_workspace(uuid)'::regprocedure);
 needle:=' ''customers'',coalesce';
 IF position(needle IN definition)=0 THEN RAISE EXCEPTION 'Unrecognized workspace opening extension point.'; END IF;
 definition:=replace(definition,needle,
 ' ''opening_records'',coalesce((SELECT jsonb_agg(to_jsonb(r)) FROM public.business_records r WHERE r.company_id=p_company AND r.data->>''opening_intake''=''true'' AND actor_branch IS NULL),''[]''),
 ''opening_items'',coalesce((SELECT jsonb_agg(to_jsonb(i)||jsonb_build_object(''status'',r.status,''record_date'',r.record_date,''outstanding'',i.amount-(SELECT coalesce(sum(s.amount),0) FROM public.financial_opening_settlements s WHERE s.item_id=i.id))) FROM public.financial_opening_items i JOIN public.business_records r ON r.id=i.record_id WHERE i.company_id=p_company AND actor_branch IS NULL),''[]''),
 '||needle);
 EXECUTE definition;
END $$;

CREATE FUNCTION erpx_private.guard_opening_evidence()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'Opening subledger evidence is immutable.' USING ERRCODE='55000'; END $$;
CREATE TRIGGER erpx_opening_evidence BEFORE UPDATE OR DELETE ON public.financial_opening_items FOR EACH ROW EXECUTE FUNCTION erpx_private.guard_opening_evidence();
CREATE TRIGGER erpx_opening_evidence BEFORE UPDATE OR DELETE ON public.financial_opening_intakes FOR EACH ROW EXECUTE FUNCTION erpx_private.guard_opening_evidence();
CREATE TRIGGER erpx_opening_evidence BEFORE UPDATE OR DELETE ON public.financial_opening_settlements FOR EACH ROW EXECUTE FUNCTION erpx_private.guard_opening_evidence();
CREATE FUNCTION erpx_private.guard_opening_inventory_cost()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF OLD.cost_price IS DISTINCT FROM NEW.cost_price AND EXISTS(SELECT FROM public.inventory WHERE product_id=OLD.id AND quantity_available<>0)
   AND EXISTS(SELECT FROM public.financial_opening_items i JOIN public.business_records r ON r.id=i.record_id WHERE i.entity_id=OLD.id AND i.kind='inventory' AND r.status='posted') THEN
   RAISE EXCEPTION 'Opening inventory requires controlled revaluation before changing standard cost.' USING ERRCODE='55000'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER erpx_opening_inventory_cost BEFORE UPDATE OF cost_price ON public.products FOR EACH ROW EXECUTE FUNCTION erpx_private.guard_opening_inventory_cost();
DO $$ DECLARE f record; BEGIN
 FOR f IN SELECT p.oid::regprocedure signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='erpx_private'
 AND p.proname IN('guard_supplier_nonrecoverable_tax','validate_opening_schedules','prepare_opening_intake','guard_opening_control_schedules','post_opening_inventory','opening_outstanding','merge_opening_statement','guard_opening_evidence','guard_opening_inventory_cost') LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.signature);
 END LOOP;
 FOR f IN SELECT p.oid::regprocedure signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
 AND p.proname IN('prepare_opening_journal','prepare_financial_opening','settle_financial_opening','opening_balance_aging','customer_statement','supplier_statement') LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.signature);
   EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f.signature);
 END LOOP;
END $$;
COMMIT;
