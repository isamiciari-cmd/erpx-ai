BEGIN;
CREATE FUNCTION public.save_supplier_bill(p_company uuid,p_id uuid,p_expected_version integer,p_document jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE old public.supplier_bills%ROWTYPE; result public.supplier_bills%ROWTYPE; item jsonb; product public.products%ROWTYPE;
  branch uuid:=(p_document->>'branch_id')::uuid; supplier uuid:=(p_document->>'supplier_id')::uuid;
  invoice_date date:=(p_document->>'invoice_date')::date; due_date date:=(p_document->>'due_date')::date;
  quantity numeric; cost numeric; rate numeric; net numeric; vat numeric; net_total numeric:=0; vat_total numeric:=0; normalized jsonb:='[]';
BEGIN
  PERFORM erpx_private.require_financial_access(p_company,branch,true);
  IF jsonb_typeof(p_document) IS DISTINCT FROM 'object' OR invoice_date IS NULL OR invoice_date>current_date
    OR due_date IS NULL OR due_date<invoice_date OR length(btrim(coalesce(p_document->>'invoice_number',''))) NOT BETWEEN 1 AND 100
    OR jsonb_typeof(p_document->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p_document->'lines') NOT BETWEEN 1 AND 200
    OR NOT EXISTS(SELECT FROM public.suppliers WHERE id=supplier AND company_id=p_company AND status='active') THEN
    RAISE EXCEPTION 'Valid supplier document, dates and lines required.' USING ERRCODE='22023'; END IF;
  IF p_id IS NOT NULL THEN
    SELECT * INTO old FROM public.supplier_bills WHERE id=p_id AND company_id=p_company FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Bill unavailable.' USING ERRCODE='42501'; END IF;
    PERFORM erpx_private.require_financial_access(p_company,old.branch_id,true);
    IF old.status<>'draft' OR old.version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION 'Bill changed or is no longer editable.' USING ERRCODE='40001'; END IF;
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_document->'lines') LOOP
    quantity:=(item->>'quantity')::numeric;cost:=erpx_private.financial_money((item->>'unit_cost')::numeric,true);rate:=(item->>'vat_rate')::numeric;
    SELECT * INTO product FROM public.products WHERE id=(item->>'product_id')::uuid AND company_id=p_company AND is_active FOR SHARE;
    IF NOT FOUND OR NOT coalesce(product.track_inventory,true) OR quantity IS NULL OR quantity<=0 OR quantity>1000000 OR quantity<>trunc(quantity)
      OR rate IS NULL OR rate::text IN('NaN','Infinity','-Infinity') OR rate<0 OR rate>100 OR rate<>round(rate,2)
      OR NOT EXISTS(SELECT FROM public.warehouses WHERE id=(item->>'warehouse_id')::uuid AND company_id=p_company AND is_active AND branch_id IS NOT DISTINCT FROM branch) THEN
      RAISE EXCEPTION 'Select active inventory products and warehouses in the bill branch; whole quantities and valid VAT are required.' USING ERRCODE='22023'; END IF;
    -- Existing operational costing is catalog standard cost; do not silently change it.
    IF cost IS DISTINCT FROM product.cost_price THEN RAISE EXCEPTION 'Supplier unit cost must match the configured inventory cost; a price-variance policy is required otherwise.' USING ERRCODE='22023'; END IF;
    net:=round(quantity*cost,2);vat:=round(net*rate/100,2);net_total:=net_total+net;vat_total:=vat_total+vat;
    normalized:=normalized||jsonb_build_array(jsonb_build_object('product_id',product.id,'warehouse_id',(item->>'warehouse_id')::uuid,
      'quantity',quantity,'unit_cost',cost,'vat_rate',rate,'net_amount',net,'vat_amount',vat));
  END LOOP;
  PERFORM erpx_private.financial_money(net_total+vat_total,true);
  IF p_id IS NULL THEN
    INSERT INTO public.supplier_bills(company_id,branch_id,supplier_id,invoice_number,invoice_date,due_date,currency_code,lines,net_amount,vat_amount,total_amount,created_by)
      SELECT p_company,branch,supplier,btrim(p_document->>'invoice_number'),invoice_date,due_date,c.currency,normalized,net_total,vat_total,net_total+vat_total,auth.uid()
      FROM public.companies c WHERE c.id=p_company RETURNING * INTO result;
  ELSE
    UPDATE public.supplier_bills SET branch_id=branch,supplier_id=supplier,invoice_number=btrim(p_document->>'invoice_number'),
      invoice_date=save_supplier_bill.invoice_date,due_date=save_supplier_bill.due_date,lines=normalized,net_amount=net_total,vat_amount=vat_total,
      total_amount=net_total+vat_total,version=version+1 WHERE id=p_id RETURNING * INTO result;
  END IF;
  PERFORM erpx_private.financial_audit(p_company,'supplier_bill_saved','supplier_bill',result.id,jsonb_build_object('version',result.version));
  RETURN to_jsonb(result);
END $$;
CREATE FUNCTION public.transition_supplier_bill(p_company uuid,p_bill uuid,p_expected_version integer,p_target text,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE bill public.supplier_bills%ROWTYPE; replay uuid; item jsonb; journal uuid; recovered boolean; debit uuid; tax uuid; payable uuid;
BEGIN
  SELECT * INTO bill FROM public.supplier_bills WHERE id=p_bill AND company_id=p_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bill unavailable.' USING ERRCODE='42501'; END IF;
  PERFORM erpx_private.require_financial_access(p_company,bill.branch_id,true);
  replay:=erpx_private.begin_financial_command(p_company,p_request,'supplier_transition',jsonb_build_object('bill',p_bill,'version',p_expected_version,'target',p_target));
  IF replay IS NOT NULL THEN RETURN to_jsonb(bill); END IF;
  IF bill.version IS DISTINCT FROM p_expected_version OR NOT ((bill.status='draft' AND p_target IN('submitted','cancelled'))
    OR (bill.status='submitted' AND p_target IN('approved','cancelled')) OR (bill.status='approved' AND p_target='posted')) THEN
    RAISE EXCEPTION 'Invalid or stale supplier bill transition.' USING ERRCODE='40001'; END IF;
  IF p_target='approved' THEN
    PERFORM erpx_private.require_financial_reviewer(p_company,bill.branch_id,bill.created_by);
    bill.approved_by:=auth.uid();
  ELSIF p_target='posted' THEN
    IF bill.approved_by IS NULL THEN RAISE EXCEPTION 'Approved bill required.' USING ERRCODE='42501'; END IF;
    SELECT (policy->>'recoverable_input_vat')::boolean INTO recovered FROM public.financial_policies WHERE company_id=p_company;
    IF recovered IS NULL THEN RAISE EXCEPTION 'Configure explicit input VAT policy.' USING ERRCODE='22023'; END IF;
    debit:=erpx_private.financial_account(p_company,'inventory');payable:=erpx_private.financial_account(p_company,'payables');
    IF bill.vat_amount>0 AND recovered THEN tax:=erpx_private.financial_account(p_company,'input_vat'); END IF;
    -- Stable product order prevents two multi-product receipts taking opposing locks.
    FOR item IN SELECT value FROM jsonb_array_elements(bill.lines) ORDER BY value->>'product_id',value->>'warehouse_id' LOOP
      PERFORM 1 FROM public.products WHERE id=(item->>'product_id')::uuid AND company_id=p_company AND is_active AND cost_price=(item->>'unit_cost')::numeric FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Inventory product or valuation changed; review the bill.' USING ERRCODE='40001'; END IF;
      IF NOT EXISTS(SELECT FROM public.warehouses WHERE id=(item->>'warehouse_id')::uuid AND company_id=p_company AND is_active AND branch_id IS NOT DISTINCT FROM bill.branch_id) THEN
        RAISE EXCEPTION 'Bill warehouse unavailable.' USING ERRCODE='42501'; END IF;
      INSERT INTO public.inventory(product_id,warehouse_id,quantity_available,quantity_reserved,quantity_on_order,created_at,updated_at)
        VALUES((item->>'product_id')::uuid,(item->>'warehouse_id')::uuid,(item->>'quantity')::integer,0,0,now(),now())
        ON CONFLICT(product_id,warehouse_id) DO UPDATE SET quantity_available=inventory.quantity_available+excluded.quantity_available,updated_at=now();
      INSERT INTO public.inventory_movements(company_id,product_id,warehouse_id,movement_number,movement_date,movement_type,quantity,reference_type,reference_id,notes,performed_by,created_by)
        VALUES(p_company,(item->>'product_id')::uuid,(item->>'warehouse_id')::uuid,'AP-'||bill.id||'-'||(SELECT count(*) FROM public.inventory_movements WHERE reference_id=bill.id),
          bill.invoice_date::timestamp AT TIME ZONE 'UTC','IN',(item->>'quantity')::integer,'supplier_bill',bill.id,bill.invoice_number,auth.uid(),auth.uid());
    END LOOP;
    journal:=erpx_private.write_financial_journal(p_company,bill.branch_id,bill.invoice_date,'APINV-'||bill.id,'Supplier invoice '||bill.invoice_number,
      jsonb_build_array(jsonb_build_object('account_id',debit,'debit',bill.net_amount+CASE WHEN recovered THEN 0 ELSE bill.vat_amount END,'credit',0),
        jsonb_build_object('account_id',payable,'debit',0,'credit',bill.total_amount))
      ||CASE WHEN tax IS NOT NULL THEN jsonb_build_array(jsonb_build_object('account_id',tax,'debit',bill.vat_amount,'credit',0)) ELSE '[]'::jsonb END);
  END IF;
  UPDATE public.supplier_bills SET status=p_target,version=version+1,approved_by=bill.approved_by,journal_id=coalesce(journal,journal_id) WHERE id=p_bill RETURNING * INTO bill;
  PERFORM erpx_private.finish_financial_command(p_company,p_request,p_bill);
  PERFORM erpx_private.financial_audit(p_company,'supplier_bill_'||p_target,'supplier_bill',p_bill,jsonb_build_object('version',bill.version,'request_id',p_request));
  RETURN to_jsonb(bill);
END $$;

CREATE FUNCTION public.save_bank_account(p_company uuid,p_id uuid,p_branch uuid,p_name text,p_account uuid,p_currency text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result public.financial_bank_accounts%ROWTYPE;
BEGIN
  PERFORM erpx_private.require_financial_access(p_company,p_branch,true,true);
  IF length(btrim(coalesce(p_name,''))) NOT BETWEEN 1 AND 160 OR NOT EXISTS(SELECT FROM public.companies WHERE id=p_company AND currency=p_currency)
    OR NOT EXISTS(SELECT FROM public.chart_of_accounts WHERE id=p_account AND company_id=p_company AND account_type='asset' AND is_active AND is_posting) THEN
    RAISE EXCEPTION 'Valid bank name, company currency and active asset posting account required.' USING ERRCODE='22023'; END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.financial_bank_accounts(company_id,branch_id,name,account_id,currency_code,created_by)
      VALUES(p_company,p_branch,btrim(p_name),p_account,p_currency,auth.uid()) RETURNING * INTO result;
  ELSE
    SELECT * INTO result FROM public.financial_bank_accounts WHERE id=p_id AND company_id=p_company FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Bank account unavailable.' USING ERRCODE='42501'; END IF;
    IF (result.branch_id,result.account_id,result.currency_code) IS DISTINCT FROM(p_branch,p_account,p_currency) THEN
      RAISE EXCEPTION 'Bank posting identity is immutable; create a separate bank account.' USING ERRCODE='55000'; END IF;
    UPDATE public.financial_bank_accounts SET name=btrim(p_name) WHERE id=p_id RETURNING * INTO result;
  END IF;
  PERFORM erpx_private.financial_audit(p_company,'bank_account_configured','bank_account',result.id,jsonb_build_object('account_id',p_account));
  RETURN to_jsonb(result);
END $$;

CREATE FUNCTION public.record_supplier_payment(p_company uuid,p_supplier uuid,p_bank_account uuid,p_amount numeric,p_date date,p_allocations jsonb,p_reference text,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE bank public.financial_bank_accounts%ROWTYPE; bill public.supplier_bills%ROWTYPE; result public.supplier_payments%ROWTYPE;
  item jsonb; allocated numeric:=0; amount numeric; settled numeric; replay uuid; journal uuid; account uuid;
BEGIN
  SELECT * INTO bank FROM public.financial_bank_accounts WHERE id=p_bank_account AND company_id=p_company AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bank account unavailable.' USING ERRCODE='42501'; END IF;
  PERFORM erpx_private.require_financial_access(p_company,bank.branch_id,true);
  PERFORM erpx_private.financial_money(p_amount,true);
  IF p_date IS NULL OR p_date>current_date OR length(btrim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 100
    OR jsonb_typeof(p_allocations) IS DISTINCT FROM 'array' OR jsonb_array_length(p_allocations) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Valid dated payment, allocations and reference required.' USING ERRCODE='22023'; END IF;
  replay:=erpx_private.begin_financial_command(p_company,p_request,'supplier_payment',jsonb_build_object('supplier',p_supplier,'bank',p_bank_account,'amount',p_amount,'date',p_date,'allocations',p_allocations,'reference',p_reference));
  IF replay IS NOT NULL THEN RETURN(SELECT to_jsonb(p) FROM public.supplier_payments p WHERE id=replay); END IF;
  IF (SELECT count(DISTINCT value->>'bill_id') FROM jsonb_array_elements(p_allocations))<>jsonb_array_length(p_allocations) THEN
    RAISE EXCEPTION 'Duplicate bill allocation.' USING ERRCODE='22023'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_allocations) ORDER BY value->>'bill_id' LOOP
    amount:=erpx_private.financial_money((item->>'amount')::numeric,true);
    SELECT * INTO bill FROM public.supplier_bills WHERE id=(item->>'bill_id')::uuid AND company_id=p_company AND supplier_id=p_supplier AND status='posted' FOR UPDATE;
    IF NOT FOUND OR bill.branch_id IS DISTINCT FROM bank.branch_id OR bill.currency_code<>bank.currency_code OR bill.invoice_date>p_date THEN
      RAISE EXCEPTION 'Posted supplier bill in the same branch, currency and date scope required.' USING ERRCODE='42501'; END IF;
    IF bill.approved_by=auth.uid() THEN RAISE EXCEPTION 'Supplier approval and payment require separate operators.' USING ERRCODE='42501'; END IF;
    SELECT coalesce(sum(a.amount),0) INTO settled FROM public.supplier_payment_allocations a WHERE a.bill_id=bill.id;
    IF amount>bill.total_amount-settled THEN RAISE EXCEPTION 'Supplier allocation exceeds outstanding balance.' USING ERRCODE='22023'; END IF;
    allocated:=allocated+amount;
  END LOOP;
  IF allocated<>p_amount THEN RAISE EXCEPTION 'Supplier allocations must equal the payment.' USING ERRCODE='22023'; END IF;
  account:=erpx_private.financial_account(p_company,'payables');
  journal:=erpx_private.write_financial_journal(p_company,bank.branch_id,p_date,'APPAY-'||p_request,'Supplier payment '||p_reference,
    jsonb_build_array(jsonb_build_object('account_id',account,'debit',p_amount,'credit',0),jsonb_build_object('account_id',bank.account_id,'debit',0,'credit',p_amount)));
  INSERT INTO public.supplier_payments(company_id,branch_id,supplier_id,bank_account_id,amount,payment_date,reference,request_id,journal_id,created_by)
    VALUES(p_company,bank.branch_id,p_supplier,p_bank_account,p_amount,p_date,p_reference,p_request,journal,auth.uid()) RETURNING * INTO result;
  INSERT INTO public.supplier_payment_allocations(payment_id,bill_id,amount)
    SELECT result.id,(value->>'bill_id')::uuid,(value->>'amount')::numeric FROM jsonb_array_elements(p_allocations);
  PERFORM erpx_private.finish_financial_command(p_company,p_request,result.id);
  PERFORM erpx_private.financial_audit(p_company,'supplier_payment_posted','supplier_payment',result.id,jsonb_build_object('request_id',p_request,'amount',p_amount));
  RETURN to_jsonb(result);
END $$;

CREATE FUNCTION public.record_customer_receipt(p_company uuid,p_customer uuid,p_bank_account uuid,p_amount numeric,p_date date,p_allocations jsonb,p_reference text,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE bank public.financial_bank_accounts%ROWTYPE; invoice public.invoices%ROWTYPE; result public.customer_receipts%ROWTYPE;
  item jsonb; allocated numeric:=0; amount numeric; replay uuid; journal uuid; account uuid; advance uuid; payment uuid; position integer:=0;
BEGIN
  SELECT * INTO bank FROM public.financial_bank_accounts WHERE id=p_bank_account AND company_id=p_company AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bank account unavailable.' USING ERRCODE='42501'; END IF;
  PERFORM erpx_private.require_financial_access(p_company,bank.branch_id,true);
  PERFORM erpx_private.financial_money(p_amount,true);
  IF p_date IS NULL OR p_date>current_date OR length(btrim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 100
    OR jsonb_typeof(p_allocations) IS DISTINCT FROM 'array' OR jsonb_array_length(p_allocations)>200
    OR NOT EXISTS(SELECT FROM public.customers WHERE id=p_customer AND company_id=p_company AND status='active') THEN
    RAISE EXCEPTION 'Valid customer receipt details required.' USING ERRCODE='22023'; END IF;
  replay:=erpx_private.begin_financial_command(p_company,p_request,'customer_receipt',jsonb_build_object('customer',p_customer,'bank',p_bank_account,'amount',p_amount,'date',p_date,'allocations',p_allocations,'reference',p_reference));
  IF replay IS NOT NULL THEN RETURN(SELECT to_jsonb(r) FROM public.customer_receipts r WHERE id=replay); END IF;
  IF (SELECT count(DISTINCT value->>'invoice_id') FROM jsonb_array_elements(p_allocations))<>jsonb_array_length(p_allocations) THEN RAISE EXCEPTION 'Duplicate invoice allocation.' USING ERRCODE='22023'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_allocations) ORDER BY value->>'invoice_id' LOOP
    amount:=erpx_private.financial_money((item->>'amount')::numeric,true);
    SELECT * INTO invoice FROM public.invoices WHERE id=(item->>'invoice_id')::uuid AND company_id=p_company AND customer_id=p_customer FOR UPDATE;
    IF NOT FOUND OR invoice.currency_code<>bank.currency_code OR invoice.issue_date>p_date OR invoice.status NOT IN('issued','partial','unpaid','overdue')
      OR NOT EXISTS(SELECT FROM public.journal_entries WHERE company_id=p_company AND entry_number='INV-'||invoice.id AND status='posted' AND branch_id IS NOT DISTINCT FROM bank.branch_id) THEN
      RAISE EXCEPTION 'Recognized customer invoice in the same branch required.' USING ERRCODE='42501'; END IF;
    IF amount>invoice.amount_due THEN RAISE EXCEPTION 'Receipt allocation exceeds outstanding amount.' USING ERRCODE='22023'; END IF;
    allocated:=allocated+amount;
  END LOOP;
  IF allocated>p_amount THEN RAISE EXCEPTION 'Receipt allocations exceed received amount.' USING ERRCODE='22023'; END IF;
  account:=erpx_private.financial_account(p_company,'receivables');
  IF allocated<p_amount THEN advance:=erpx_private.financial_account(p_company,'customer_advances'); END IF;
  journal:=erpx_private.write_financial_journal(p_company,bank.branch_id,p_date,'ARREC-'||p_request,'Customer receipt '||p_reference,
    jsonb_build_array(jsonb_build_object('account_id',bank.account_id,'debit',p_amount,'credit',0))
    ||CASE WHEN allocated>0 THEN jsonb_build_array(jsonb_build_object('account_id',account,'debit',0,'credit',allocated)) ELSE '[]'::jsonb END
    ||CASE WHEN advance IS NOT NULL THEN jsonb_build_array(jsonb_build_object('account_id',advance,'debit',0,'credit',p_amount-allocated)) ELSE '[]'::jsonb END);
  INSERT INTO public.customer_receipts(company_id,branch_id,customer_id,bank_account_id,amount,receipt_date,reference,request_id,unapplied_amount,journal_id,created_by)
    VALUES(p_company,bank.branch_id,p_customer,p_bank_account,p_amount,p_date,p_reference,p_request,p_amount-allocated,journal,auth.uid()) RETURNING * INTO result;
  FOR item IN SELECT value FROM jsonb_array_elements(p_allocations) ORDER BY value->>'invoice_id' LOOP
    position:=position+1;
    INSERT INTO public.payments(company_id,branch_id,customer_id,invoice_id,payment_number,payment_date,payment_method,amount,currency_code,reference_number,status,created_by)
      VALUES(p_company,bank.branch_id,p_customer,(item->>'invoice_id')::uuid,'AR-'||p_request||'-'||position,p_date::timestamp AT TIME ZONE 'UTC','bank_transfer',(item->>'amount')::numeric,bank.currency_code,p_reference,'completed',auth.uid()) RETURNING id INTO payment;
    INSERT INTO public.customer_receipt_allocations(receipt_id,invoice_id,amount,payment_id) VALUES(result.id,(item->>'invoice_id')::uuid,(item->>'amount')::numeric,payment);
  END LOOP;
  PERFORM erpx_private.finish_financial_command(p_company,p_request,result.id);
  PERFORM erpx_private.financial_audit(p_company,'customer_receipt_posted','customer_receipt',result.id,jsonb_build_object('request_id',p_request,'amount',p_amount,'unapplied',p_amount-allocated));
  RETURN to_jsonb(result);
END $$;

CREATE FUNCTION public.payable_aging(p_company uuid,p_as_of date,p_supplier uuid DEFAULT NULL)
RETURNS TABLE(bill_id uuid,invoice_number text,supplier_id uuid,due_date date,outstanding numeric,overdue_days integer,bucket text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE buckets jsonb;
BEGIN
  IF p_as_of IS NULL OR p_as_of>current_date OR NOT public.business_can_access(p_company,'finance_journal',false) THEN RAISE EXCEPTION 'Payable aging access or date denied.' USING ERRCODE='42501'; END IF;
  SELECT policy->'aging_buckets' INTO buckets FROM public.financial_policies WHERE company_id=p_company;
  RETURN QUERY SELECT b.id,b.invoice_number,b.supplier_id,b.due_date,b.total_amount-coalesce(paid.amount,0),greatest(0,p_as_of-b.due_date),
    CASE WHEN b.due_date>=p_as_of THEN 'current' WHEN p_as_of-b.due_date<=coalesce((buckets->>0)::int,30) THEN 'bucket_1'
      WHEN p_as_of-b.due_date<=coalesce((buckets->>1)::int,60) THEN 'bucket_2' WHEN p_as_of-b.due_date<=coalesce((buckets->>2)::int,90) THEN 'bucket_3' ELSE 'older' END
    FROM public.supplier_bills b LEFT JOIN LATERAL(SELECT sum(a.amount) amount FROM public.supplier_payment_allocations a JOIN public.supplier_payments p ON p.id=a.payment_id WHERE a.bill_id=b.id AND p.payment_date<=p_as_of) paid ON true
    WHERE b.company_id=p_company AND b.status='posted' AND b.invoice_date<=p_as_of AND(p_supplier IS NULL OR b.supplier_id=p_supplier)
      AND erpx_private.financial_journal_in_scope(p_company,b.branch_id) AND b.total_amount-coalesce(paid.amount,0)>0 ORDER BY b.due_date,b.id;
END $$;
CREATE FUNCTION public.supplier_statement(p_company uuid,p_supplier uuid,p_as_of date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE entries jsonb; total numeric;
BEGIN
  IF p_as_of IS NULL OR p_as_of>current_date OR NOT public.business_can_access(p_company,'finance_journal',false)
    OR NOT EXISTS(SELECT FROM public.suppliers WHERE id=p_supplier AND company_id=p_company) THEN RAISE EXCEPTION 'Supplier statement unavailable.' USING ERRCODE='42501'; END IF;
  WITH movements AS(
    SELECT b.invoice_date date,b.invoice_number reference,'invoice' kind,b.id document_id,0::numeric debit,b.total_amount credit
    FROM public.supplier_bills b WHERE b.company_id=p_company AND b.supplier_id=p_supplier AND b.status='posted' AND b.invoice_date<=p_as_of AND erpx_private.financial_journal_in_scope(p_company,b.branch_id)
    UNION ALL SELECT p.payment_date,p.reference,'payment',p.id,p.amount,0 FROM public.supplier_payments p
    WHERE p.company_id=p_company AND p.supplier_id=p_supplier AND p.payment_date<=p_as_of AND erpx_private.financial_journal_in_scope(p_company,p.branch_id)
  ), running AS(SELECT *,sum(credit-debit) OVER(ORDER BY date,kind,document_id) balance FROM movements)
  SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY date,kind,document_id),'[]'),coalesce(sum(credit-debit),0) INTO entries,total FROM running r;
  RETURN jsonb_build_object('entries',entries,'balance',total);
END $$;

DO $$ DECLARE f record; BEGIN
 FOR f IN SELECT p.oid::regprocedure signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
 AND p.proname IN('save_supplier_bill','transition_supplier_bill','save_bank_account','record_supplier_payment','record_customer_receipt','payable_aging','supplier_statement') LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.signature);
 EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f.signature);
 END LOOP;
END $$;
COMMIT;
