BEGIN;

CREATE TABLE public.financial_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  locked boolean NOT NULL DEFAULT false,
  UNIQUE(company_id, starts_on),
  CHECK (starts_on <= ends_on)
);
ALTER TABLE public.financial_periods ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.financial_periods FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.financial_periods TO authenticated;
CREATE POLICY financial_periods_read ON public.financial_periods FOR SELECT TO authenticated
  USING (public.business_can_access(company_id,'finance_journal',false));

CREATE FUNCTION erpx_private.assert_open_financial_date(p_company uuid,p_date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  -- Read committed is needed to see a concurrent lock committed while this writer waits.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Financial posting requires read committed isolation.' USING ERRCODE='25001';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended(p_company::text,67201));
  IF EXISTS (SELECT FROM public.financial_periods p WHERE p.company_id=p_company
    AND p.locked AND p_date BETWEEN p.starts_on AND p.ends_on) THEN
    RAISE EXCEPTION 'Financial period is locked.' USING ERRCODE='55000';
  END IF;
END $$;

CREATE FUNCTION erpx_private.guard_financial_period()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_TABLE_NAME='journal_entries' THEN
    IF NEW.status='posted' THEN PERFORM erpx_private.assert_open_financial_date(NEW.company_id,NEW.entry_date); END IF;
  ELSE
    IF TG_OP IN ('UPDATE','DELETE') THEN
      IF OLD.movement_date IS NULL THEN RAISE EXCEPTION 'Inventory movement date is missing.' USING ERRCODE='22023'; END IF;
      PERFORM erpx_private.assert_open_financial_date(OLD.company_id, (OLD.movement_date AT TIME ZONE 'UTC')::date);
    END IF;
    IF TG_OP IN ('INSERT','UPDATE') THEN
      IF NEW.movement_date IS NULL THEN RAISE EXCEPTION 'Inventory movement date is required.' USING ERRCODE='22023'; END IF;
      PERFORM erpx_private.assert_open_financial_date(NEW.company_id, (NEW.movement_date AT TIME ZONE 'UTC')::date);
    END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER erpx_financial_date BEFORE INSERT OR UPDATE OF status,entry_date ON public.journal_entries
FOR EACH ROW EXECUTE FUNCTION erpx_private.guard_financial_period();
CREATE TRIGGER erpx_inventory_financial_date BEFORE INSERT OR UPDATE OR DELETE ON public.inventory_movements
FOR EACH ROW EXECUTE FUNCTION erpx_private.guard_financial_period();

CREATE FUNCTION public.set_financial_period(p_company uuid,p_start date,p_end date,p_locked boolean,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE existing public.financial_periods%ROWTYPE; result uuid;
BEGIN
  IF NOT public.business_can_access(p_company,'finance_journal',true)
    OR NOT public.user_has_permission('finance.periods')
    OR NOT EXISTS (SELECT FROM public.users WHERE id=auth.uid() AND company_id=p_company AND branch_id IS NULL) THEN
    RAISE EXCEPTION 'Company-wide period administration required.' USING ERRCODE='42501';
  END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Period changes require read committed isolation.' USING ERRCODE='25001';
  END IF;
  IF p_start IS NULL OR p_end IS NULL OR p_locked IS NULL OR p_start>p_end OR p_end-p_start>366
    OR length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 250 THEN
    RAISE EXCEPTION 'Valid dates and a reason are required.' USING ERRCODE='22023';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company::text,67201));
  SELECT * INTO existing FROM public.financial_periods WHERE company_id=p_company AND starts_on=p_start AND ends_on=p_end;
  IF FOUND THEN
    IF existing.locked=p_locked THEN RETURN existing.id; END IF;
    UPDATE public.financial_periods SET locked=p_locked WHERE id=existing.id RETURNING id INTO result;
  ELSE
    IF EXISTS (SELECT FROM public.financial_periods WHERE company_id=p_company AND starts_on<=p_end AND ends_on>=p_start) THEN
      RAISE EXCEPTION 'Financial periods must not overlap.' USING ERRCODE='23514';
    END IF;
    INSERT INTO public.financial_periods(company_id,starts_on,ends_on,locked) VALUES(p_company,p_start,p_end,p_locked)
      RETURNING id INTO result;
  END IF;
  INSERT INTO public.audit_logs(company_id,user_id,action,entity_type,entity_id,old_values,new_values)
    VALUES(p_company,auth.uid(),CASE WHEN p_locked THEN 'financial_period_locked' WHEN existing.id IS NOT NULL
      THEN 'financial_period_reopened' ELSE 'financial_period_created' END,'financial_period',result,
      CASE WHEN existing.id IS NOT NULL THEN jsonb_build_object('locked',existing.locked) END,
      jsonb_build_object('locked',p_locked,'starts_on',p_start,'ends_on',p_end,'reason',btrim(p_reason)));
  RETURN result;
END $$;

CREATE FUNCTION public.receivable_aging(p_company uuid,p_as_of date,p_customer uuid DEFAULT NULL)
RETURNS TABLE(invoice_id uuid, invoice_number varchar, customer_id uuid, due_date date, currency_code varchar,
  outstanding numeric, overdue_days integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF p_as_of IS NULL OR p_as_of>current_date THEN RAISE EXCEPTION 'Invalid aging date.' USING ERRCODE='22023'; END IF;
  IF NOT public.business_can_access(p_company,'finance_journal',false) THEN
    RAISE EXCEPTION 'Receivable access denied.' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT i.id,i.invoice_number,i.customer_id,i.due_date,i.currency_code::varchar,
    i.total_amount-coalesce(receipts.total,0),greatest(0,p_as_of-i.due_date)
  FROM public.invoices i JOIN public.journal_entries j ON j.company_id=i.company_id
    AND j.entry_number='INV-'||i.id::text AND j.status='posted' AND j.entry_date<=p_as_of
  LEFT JOIN LATERAL (SELECT sum(p.amount) AS total FROM public.payments p WHERE p.company_id=i.company_id
    AND p.invoice_id=i.id AND p.status='completed' AND p.payment_date<(p_as_of+1)::timestamp AT TIME ZONE 'UTC') receipts ON true
  WHERE i.company_id=p_company AND (p_customer IS NULL OR i.customer_id=p_customer)
    AND erpx_private.financial_journal_in_scope(j.company_id,j.branch_id)
    AND i.status NOT IN ('draft','cancelled','void','refunded')
    AND i.total_amount-coalesce(receipts.total,0)>0
  ORDER BY i.due_date,i.id;
END $$;

REVOKE ALL ON FUNCTION erpx_private.assert_open_financial_date(uuid,date),erpx_private.guard_financial_period()
  FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.set_financial_period(uuid,date,date,boolean,text),public.receivable_aging(uuid,date,uuid)
  FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_financial_period(uuid,date,date,boolean,text),public.receivable_aging(uuid,date,uuid)
  TO authenticated;
COMMIT;
