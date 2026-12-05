BEGIN;

-- Source documents use the existing immutable journals, balance constraint and period lock.
-- No production chart or accountant approval is seeded here.
CREATE TABLE public.financial_account_mappings (
  company_id uuid NOT NULL REFERENCES public.companies(id),
  mapping_key text NOT NULL CHECK (mapping_key IN ('receivables','payables','inventory','input_vat','output_vat','revenue','bank_fees','capital','retained_earnings','receipt_clearing','customer_advances','cash','bank_settlement','cost_of_goods_sold')),
  account_id uuid NOT NULL REFERENCES public.chart_of_accounts(id),
  configured_by uuid NOT NULL REFERENCES public.users(id), configured_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(company_id,mapping_key)
);
CREATE TABLE public.financial_policies (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id), policy jsonb NOT NULL,
  review_status text NOT NULL DEFAULT 'pending_accountant_review' CHECK(review_status='pending_accountant_review'),
  configured_by uuid NOT NULL REFERENCES public.users(id), configured_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.financial_command_requests (
  company_id uuid NOT NULL REFERENCES public.companies(id), request_id uuid NOT NULL,
  kind text NOT NULL, payload jsonb NOT NULL, result_id uuid, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(company_id,request_id)
);
CREATE TABLE public.financial_bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES public.companies(id),
  branch_id uuid REFERENCES public.branches(id), name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 160),
  account_id uuid NOT NULL REFERENCES public.chart_of_accounts(id), currency_code text NOT NULL,
  is_active boolean NOT NULL DEFAULT true, created_by uuid NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(company_id,account_id)
);
CREATE TABLE public.supplier_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES public.companies(id),
  branch_id uuid REFERENCES public.branches(id),supplier_id uuid NOT NULL REFERENCES public.suppliers(id),
  invoice_number text NOT NULL CHECK(length(btrim(invoice_number)) BETWEEN 1 AND 100),
  invoice_date date NOT NULL,due_date date NOT NULL CHECK(due_date>=invoice_date),currency_code text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN('draft','submitted','approved','posted','cancelled')),
  version integer NOT NULL DEFAULT 1, lines jsonb NOT NULL,
  net_amount numeric(18,2) NOT NULL CHECK(net_amount>0),vat_amount numeric(18,2) NOT NULL CHECK(vat_amount>=0),
  total_amount numeric(18,2) NOT NULL CHECK(total_amount=net_amount+vat_amount),
  created_by uuid NOT NULL REFERENCES public.users(id),approved_by uuid REFERENCES public.users(id),
  journal_id uuid UNIQUE REFERENCES public.journal_entries(id),created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(company_id,supplier_id,invoice_number)
);
CREATE TABLE public.supplier_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES public.companies(id),
  branch_id uuid REFERENCES public.branches(id),supplier_id uuid NOT NULL REFERENCES public.suppliers(id),
  bank_account_id uuid NOT NULL REFERENCES public.financial_bank_accounts(id),amount numeric(18,2) NOT NULL CHECK(amount>0),
  payment_date date NOT NULL,reference text NOT NULL,request_id uuid NOT NULL,
  journal_id uuid UNIQUE REFERENCES public.journal_entries(id),created_by uuid NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(company_id,request_id)
);
CREATE TABLE public.supplier_payment_allocations (
  payment_id uuid NOT NULL REFERENCES public.supplier_payments(id),bill_id uuid NOT NULL REFERENCES public.supplier_bills(id),
  amount numeric(18,2) NOT NULL CHECK(amount>0),PRIMARY KEY(payment_id,bill_id)
);
CREATE TABLE public.customer_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES public.companies(id),
  branch_id uuid REFERENCES public.branches(id),customer_id uuid NOT NULL REFERENCES public.customers(id),
  bank_account_id uuid NOT NULL REFERENCES public.financial_bank_accounts(id),amount numeric(18,2) NOT NULL CHECK(amount>0),
  receipt_date date NOT NULL,reference text NOT NULL,request_id uuid NOT NULL,
  unapplied_amount numeric(18,2) NOT NULL CHECK(unapplied_amount>=0),
  journal_id uuid UNIQUE REFERENCES public.journal_entries(id),created_by uuid NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(company_id,request_id)
);
CREATE TABLE public.customer_receipt_allocations (
  receipt_id uuid NOT NULL REFERENCES public.customer_receipts(id),invoice_id uuid NOT NULL REFERENCES public.invoices(id),
  amount numeric(18,2) NOT NULL CHECK(amount>0),payment_id uuid NOT NULL REFERENCES public.payments(id),
  PRIMARY KEY(receipt_id,invoice_id)
);
CREATE TABLE public.bank_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES public.companies(id),
  branch_id uuid REFERENCES public.branches(id),bank_account_id uuid NOT NULL REFERENCES public.financial_bank_accounts(id),
  starts_on date NOT NULL,ends_on date NOT NULL CHECK(ends_on>=starts_on),
  opening_balance numeric(18,2) NOT NULL,closing_balance numeric(18,2) NOT NULL,
  status text NOT NULL DEFAULT 'imported' CHECK(status IN('imported','approved')),
  created_by uuid NOT NULL REFERENCES public.users(id),approved_by uuid REFERENCES public.users(id),request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(company_id,request_id)
);
CREATE TABLE public.bank_statement_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES public.companies(id),
  bank_account_id uuid NOT NULL REFERENCES public.financial_bank_accounts(id),statement_id uuid NOT NULL REFERENCES public.bank_statements(id),
  external_id text NOT NULL CHECK(length(external_id) BETWEEN 1 AND 120),booked_on date NOT NULL,
  description text NOT NULL,amount numeric(18,2) NOT NULL CHECK(amount<>0),
  UNIQUE(bank_account_id,external_id)
);
CREATE TABLE public.bank_statement_matches (
  statement_line_id uuid NOT NULL REFERENCES public.bank_statement_lines(id),
  journal_line_id uuid NOT NULL REFERENCES public.journal_entry_lines(id),amount numeric(18,2) NOT NULL CHECK(amount<>0),
  created_by uuid NOT NULL REFERENCES public.users(id),created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(statement_line_id,journal_line_id)
);
CREATE TABLE public.financial_opening_reviews (
  record_id uuid PRIMARY KEY REFERENCES public.business_records(id),company_id uuid NOT NULL REFERENCES public.companies(id),
  approved_by uuid NOT NULL REFERENCES public.users(id),approved_at timestamptz NOT NULL DEFAULT now(),reason text NOT NULL
);
CREATE TABLE public.financial_year_closes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES public.companies(id),
  starts_on date NOT NULL,ends_on date NOT NULL,currency_code text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN('draft','approved','posted')),version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL REFERENCES public.users(id),approved_by uuid REFERENCES public.users(id),
  journal_id uuid UNIQUE REFERENCES public.journal_entries(id),request_id uuid NOT NULL,
  approved_fingerprint text,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(company_id,starts_on),UNIQUE(company_id,request_id)
);
CREATE INDEX supplier_bills_scope ON public.supplier_bills(company_id,branch_id,invoice_date,status);
CREATE INDEX supplier_allocations_bill ON public.supplier_payment_allocations(bill_id);
CREATE INDEX customer_allocations_invoice ON public.customer_receipt_allocations(invoice_id);
CREATE INDEX bank_statement_matches_journal ON public.bank_statement_matches(journal_line_id);

CREATE FUNCTION erpx_private.require_financial_access(p_company uuid,p_branch uuid,p_write boolean,p_companywide boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor public.users%ROWTYPE;
BEGIN
  IF NOT public.business_can_access(p_company,'finance_journal',p_write) THEN
    RAISE EXCEPTION 'Finance access denied.' USING ERRCODE='42501'; END IF;
  SELECT * INTO actor FROM public.users WHERE id=auth.uid() AND company_id=p_company AND status='active';
  IF NOT FOUND OR (p_companywide AND actor.branch_id IS NOT NULL)
    OR (actor.branch_id IS NOT NULL AND actor.branch_id IS DISTINCT FROM p_branch)
    OR (p_branch IS NOT NULL AND NOT EXISTS(SELECT FROM public.branches WHERE id=p_branch AND company_id=p_company AND status='active')) THEN
    RAISE EXCEPTION 'Financial branch access denied.' USING ERRCODE='42501'; END IF;
END $$;
CREATE FUNCTION erpx_private.require_financial_reviewer(p_company uuid,p_branch uuid,p_creator uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM erpx_private.require_financial_access(p_company,p_branch,true);
  IF p_creator=auth.uid() OR NOT EXISTS(
    SELECT FROM public.users u JOIN public.roles r ON r.id=u.role_id
    WHERE u.id=auth.uid() AND u.company_id=p_company AND
      (lower(r.name) IN('owner','developer','super_admin','admin','manager','finance_manager')
       OR public.user_has_permission('finance.approve'))) THEN
    RAISE EXCEPTION 'A separate authorized financial reviewer is required.' USING ERRCODE='42501'; END IF;
END $$;
CREATE FUNCTION erpx_private.financial_money(p_value numeric,p_positive boolean DEFAULT false)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN
  IF p_value IS NULL OR p_value::text IN('NaN','Infinity','-Infinity') OR abs(p_value)>999999999999
    OR p_value<>round(p_value,2) OR (p_positive AND p_value<=0) THEN
    RAISE EXCEPTION 'Invalid financial amount or decimal precision.' USING ERRCODE='22023'; END IF;
  RETURN p_value;
END $$;
CREATE FUNCTION erpx_private.financial_account(p_company uuid,p_key text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result uuid;
BEGIN
  SELECT a.id INTO result FROM public.financial_account_mappings m JOIN public.chart_of_accounts a ON a.id=m.account_id
  WHERE m.company_id=p_company AND m.mapping_key=p_key AND a.company_id=p_company AND a.is_active AND a.is_posting;
  IF result IS NULL THEN RAISE EXCEPTION 'Configure an active posting account for %.',p_key USING ERRCODE='22023'; END IF;
  RETURN result;
END $$;
CREATE FUNCTION erpx_private.begin_financial_command(p_company uuid,p_request uuid,p_kind text,p_payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prior public.financial_command_requests%ROWTYPE;
BEGIN
  IF p_request IS NULL THEN RAISE EXCEPTION 'Request ID required.' USING ERRCODE='22023'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company::text||p_request::text,67203));
  SELECT * INTO prior FROM public.financial_command_requests WHERE company_id=p_company AND request_id=p_request;
  IF FOUND THEN
    IF prior.kind IS DISTINCT FROM p_kind OR prior.payload IS DISTINCT FROM p_payload THEN
      RAISE EXCEPTION 'Request ID was already used for different financial details.' USING ERRCODE='22023'; END IF;
    RETURN prior.result_id;
  END IF;
  INSERT INTO public.financial_command_requests(company_id,request_id,kind,payload) VALUES(p_company,p_request,p_kind,p_payload);
  RETURN NULL;
END $$;
CREATE FUNCTION erpx_private.finish_financial_command(p_company uuid,p_request uuid,p_result uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  UPDATE public.financial_command_requests SET result_id=p_result WHERE company_id=p_company AND request_id=p_request;
$$;
CREATE FUNCTION erpx_private.financial_audit(p_company uuid,p_action text,p_type text,p_id uuid,p_details jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  INSERT INTO public.audit_logs(company_id,user_id,action,entity_type,entity_id,new_values)
    VALUES(p_company,auth.uid(),p_action,p_type,p_id,p_details);
$$;
CREATE FUNCTION erpx_private.write_financial_journal(p_company uuid,p_branch uuid,p_date date,p_reference text,p_description text,p_lines jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result uuid; line jsonb; position integer:=0;
BEGIN
  PERFORM erpx_private.require_financial_access(p_company,p_branch,true);
  IF p_date IS NULL OR p_date>current_date THEN RAISE EXCEPTION 'Invalid posting date.' USING ERRCODE='22023'; END IF;
  PERFORM erpx_private.assert_open_financial_date(p_company,p_date);
  INSERT INTO public.journal_entries(company_id,branch_id,entry_number,entry_date,description,status,created_by)
    VALUES(p_company,p_branch,p_reference,p_date,p_description,'posted',auth.uid()) RETURNING id INTO result;
  FOR line IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
    position:=position+1;
    INSERT INTO public.journal_entry_lines(journal_entry_id,account_id,debit_amount,credit_amount,line_number)
      VALUES(result,(line->>'account_id')::uuid,(line->>'debit')::numeric,(line->>'credit')::numeric,position);
  END LOOP;
  RETURN result;
END $$;

CREATE FUNCTION public.configure_financial_mapping(p_company uuid,p_key text,p_account uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result public.financial_account_mappings%ROWTYPE; expected text;
BEGIN
  PERFORM erpx_private.require_financial_access(p_company,NULL,true,true);
  IF length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Configuration reason required.' USING ERRCODE='22023'; END IF;
  expected:=CASE WHEN p_key IN('receivables','inventory','input_vat','cash','bank_settlement') THEN 'asset'
    WHEN p_key IN('payables','output_vat','receipt_clearing','customer_advances') THEN 'liability'
    WHEN p_key IN('capital','retained_earnings') THEN 'equity' WHEN p_key='revenue' THEN 'revenue' WHEN p_key IN('bank_fees','cost_of_goods_sold') THEN 'expense' END;
  IF expected IS NULL OR NOT EXISTS(SELECT FROM public.chart_of_accounts WHERE id=p_account AND company_id=p_company AND is_active AND is_posting AND account_type=expected) THEN
    RAISE EXCEPTION 'Mapping requires an active company posting account of the correct type.' USING ERRCODE='22023'; END IF;
  -- Existing postings retain their account identity; a used control cannot silently move.
  IF EXISTS(SELECT FROM public.financial_account_mappings m WHERE m.company_id=p_company AND m.mapping_key=p_key AND m.account_id<>p_account
    AND EXISTS(SELECT FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id
      WHERE l.account_id=m.account_id AND j.company_id=p_company AND j.status='posted')) THEN
    RAISE EXCEPTION 'A used control mapping requires a separately approved migration.' USING ERRCODE='55000'; END IF;
  INSERT INTO public.financial_account_mappings(company_id,mapping_key,account_id,configured_by) VALUES(p_company,p_key,p_account,auth.uid())
    ON CONFLICT(company_id,mapping_key) DO UPDATE SET account_id=excluded.account_id,configured_by=auth.uid(),configured_at=now() RETURNING * INTO result;
  PERFORM erpx_private.financial_audit(p_company,'financial_mapping_configured','financial_mapping',p_account,jsonb_build_object('key',p_key,'reason',p_reason));
  RETURN to_jsonb(result);
END $$;
CREATE FUNCTION public.configure_financial_policy(p_company uuid,p_policy jsonb,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result public.financial_policies%ROWTYPE; currency text;
BEGIN
  PERFORM erpx_private.require_financial_access(p_company,NULL,true,true);
  SELECT c.currency INTO currency FROM public.companies c WHERE c.id=p_company;
  IF jsonb_typeof(p_policy)<>'object' OR p_policy->>'currency_code' IS DISTINCT FROM currency
    OR p_policy->>'inventory_system' IS DISTINCT FROM 'perpetual' OR jsonb_typeof(p_policy->'recoverable_input_vat') IS DISTINCT FROM 'boolean'
    OR jsonb_typeof(p_policy->'aging_buckets') IS DISTINCT FROM 'array' OR jsonb_array_length(p_policy->'aging_buckets')<>3
    OR NOT ((p_policy->'aging_buckets'->>0)::int>0 AND (p_policy->'aging_buckets'->>1)::int>(p_policy->'aging_buckets'->>0)::int
      AND (p_policy->'aging_buckets'->>2)::int>(p_policy->'aging_buckets'->>1)::int AND (p_policy->'aging_buckets'->>2)::int<=3650)
    OR length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Valid explicit accounting policy required.' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT FROM public.financial_policies WHERE company_id=p_company AND policy IS DISTINCT FROM p_policy)
    AND EXISTS(SELECT FROM public.supplier_bills WHERE company_id=p_company AND status='posted') THEN
    RAISE EXCEPTION 'Posted accounting policy cannot be replaced.' USING ERRCODE='55000'; END IF;
  INSERT INTO public.financial_policies(company_id,policy,configured_by) VALUES(p_company,p_policy,auth.uid())
    ON CONFLICT(company_id) DO UPDATE SET policy=excluded.policy,configured_by=auth.uid(),configured_at=now() RETURNING * INTO result;
  PERFORM erpx_private.financial_audit(p_company,'financial_policy_configured','company',p_company,jsonb_build_object('reason',p_reason,'review_status',result.review_status));
  RETURN to_jsonb(result);
END $$;

-- All source writes use RPCs; RLS remains the independent direct REST read boundary.
DO $$ DECLARE name text; BEGIN
  FOREACH name IN ARRAY ARRAY['financial_account_mappings','financial_policies','financial_command_requests','financial_bank_accounts','supplier_bills','supplier_payments','customer_receipts','bank_statements','bank_statement_lines','financial_opening_reviews','financial_year_closes'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',name);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',name);
    IF name<>'financial_command_requests' THEN
      EXECUTE format('GRANT SELECT ON public.%I TO authenticated',name);
      EXECUTE format('CREATE POLICY financial_read ON public.%I FOR SELECT TO authenticated USING (erpx_private.financial_journal_in_scope(company_id,%s))',name,
        CASE WHEN name IN('financial_bank_accounts','supplier_bills','supplier_payments','customer_receipts','bank_statements') THEN 'branch_id' ELSE 'NULL' END);
    END IF;
  END LOOP;
  FOREACH name IN ARRAY ARRAY['supplier_payment_allocations','customer_receipt_allocations','bank_statement_matches'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',name);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',name);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated',name);
  END LOOP;
END $$;
CREATE POLICY allocations_read ON public.supplier_payment_allocations FOR SELECT TO authenticated USING(EXISTS(SELECT FROM public.supplier_payments p WHERE p.id=payment_id));
CREATE POLICY allocations_read ON public.customer_receipt_allocations FOR SELECT TO authenticated USING(EXISTS(SELECT FROM public.customer_receipts p WHERE p.id=receipt_id));
DROP POLICY financial_read ON public.bank_statement_lines;
CREATE POLICY financial_read ON public.bank_statement_lines FOR SELECT TO authenticated USING(EXISTS(SELECT FROM public.bank_statements s WHERE s.id=statement_id));
CREATE POLICY matches_read ON public.bank_statement_matches FOR SELECT TO authenticated USING(EXISTS(SELECT FROM public.bank_statement_lines l WHERE l.id=statement_line_id));

-- A new function inherits platform default EXECUTE grants, so close every helper explicitly.
DO $$ DECLARE f record; BEGIN
  FOR f IN SELECT p.oid::regprocedure AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='erpx_private' AND p.proname IN('require_financial_access','require_financial_reviewer','financial_money','financial_account','begin_financial_command','finish_financial_command','financial_audit','write_financial_journal') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.signature);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.configure_financial_mapping(uuid,text,uuid,text),public.configure_financial_policy(uuid,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.configure_financial_mapping(uuid,text,uuid,text),public.configure_financial_policy(uuid,jsonb,text) TO authenticated;
COMMIT;
