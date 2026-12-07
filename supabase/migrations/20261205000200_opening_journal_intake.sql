BEGIN;

CREATE FUNCTION public.prepare_opening_journal(p_company uuid,p_date date,p_request uuid,p_lines jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prior public.business_records%ROWTYPE; debit numeric;
BEGIN
  IF NOT public.business_can_access(p_company,'finance_journal',true) OR NOT EXISTS (
    SELECT FROM public.users WHERE id=auth.uid() AND company_id=p_company AND branch_id IS NULL) THEN
    RAISE EXCEPTION 'Company-wide finance access required.' USING ERRCODE='42501';
  END IF;
  IF p_date IS NULL OR p_date>current_date OR p_request IS NULL OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Valid opening date, request and account lines required.' USING ERRCODE='22023';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company::text,67202));
  SELECT * INTO prior FROM public.business_records WHERE company_id=p_company AND module='finance_journal'
    AND data->>'opening_intake'='true';
  IF FOUND THEN
    IF prior.data->>'request_id'=p_request::text AND prior.record_date=p_date AND prior.data->'lines'=p_lines THEN
      RETURN to_jsonb(prior);
    END IF;
    RAISE EXCEPTION 'An opening intake already exists for this company.' USING ERRCODE='23505';
  END IF;
  PERFORM erpx_private.assert_open_financial_date(p_company,p_date);
  IF EXISTS (
    SELECT FROM jsonb_array_elements(p_lines) line
    LEFT JOIN public.chart_of_accounts a ON a.id=(line->>'account_id')::uuid AND a.company_id=p_company AND a.is_posting AND a.is_active
    WHERE a.id IS NULL OR coalesce((line->>'debit')::numeric,0)<>round(coalesce((line->>'debit')::numeric,0),2)
      OR coalesce((line->>'credit')::numeric,0)<>round(coalesce((line->>'credit')::numeric,0),2)
  ) THEN RAISE EXCEPTION 'Invalid opening account or decimal amount.' USING ERRCODE='22023'; END IF;
  SELECT coalesce(sum((line->>'debit')::numeric),0) INTO debit FROM jsonb_array_elements(p_lines) line;
  RETURN public.save_business_record(p_company,NULL,NULL,jsonb_build_object('module','finance_journal','title','Opening balances',
    'reference','OPENING-'||p_request::text,'status','draft','record_date',p_date,'amount',debit,
    'data',jsonb_build_object('opening_intake',true,'request_id',p_request,'lines',p_lines)));
END $$;

CREATE FUNCTION erpx_private.guard_opening_intake()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP<>'DELETE' AND NEW.data->>'opening_intake'='true' AND NOT EXISTS (
    SELECT FROM public.users WHERE id=auth.uid() AND company_id=NEW.company_id AND branch_id IS NULL) THEN
    RAISE EXCEPTION 'Company-wide finance access required for opening intake.' USING ERRCODE='42501';
  END IF;
  IF TG_OP<>'INSERT' AND OLD.data->>'opening_intake'='true' THEN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Opening intake history is immutable.' USING ERRCODE='55000'; END IF;
    IF (NEW.company_id,NEW.module,NEW.data,NEW.reference,NEW.record_date,NEW.amount) IS DISTINCT FROM
       (OLD.company_id,OLD.module,OLD.data,OLD.reference,OLD.record_date,OLD.amount) THEN
      RAISE EXCEPTION 'Opening intake evidence is immutable.' USING ERRCODE='55000';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER erpx_opening_intake_history BEFORE INSERT OR UPDATE OR DELETE ON public.business_records
FOR EACH ROW EXECUTE FUNCTION erpx_private.guard_opening_intake();
CREATE UNIQUE INDEX finance_one_opening_intake ON public.business_records(company_id)
  WHERE module='finance_journal' AND data->>'opening_intake'='true';
REVOKE ALL ON FUNCTION public.prepare_opening_journal(uuid,date,uuid,jsonb),erpx_private.guard_opening_intake() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_opening_journal(uuid,date,uuid,jsonb) TO authenticated;
COMMIT;
