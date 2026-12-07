BEGIN;

CREATE FUNCTION public.preview_receivable_control(p_company uuid,p_as_of date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE gl numeric; subledger numeric;
BEGIN
  SELECT coalesce(sum(x.outstanding),0) INTO subledger FROM public.receivable_aging(p_company,p_as_of,NULL) x;
  SELECT coalesce(sum(l.debit_amount-l.credit_amount),0) INTO gl
    FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id
    JOIN public.chart_of_accounts a ON a.id=l.account_id AND a.company_id=j.company_id
    WHERE j.company_id=p_company AND j.status='posted' AND j.entry_date<=p_as_of AND a.account_code='ERPX-AR'
      AND erpx_private.financial_journal_in_scope(j.company_id,j.branch_id);
  RETURN jsonb_build_object('ledger',gl,'subledger',subledger,'difference',gl-subledger);
END $$;

CREATE FUNCTION public.preview_financial_close(p_company uuid,p_period uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE frame public.financial_periods%ROWTYPE; pending bigint; imbalanced bigint;
BEGIN
  IF NOT public.business_can_access(p_company,'finance_journal',false) OR NOT EXISTS (
    SELECT FROM public.users WHERE id=auth.uid() AND company_id=p_company AND branch_id IS NULL) THEN
    RAISE EXCEPTION 'Company-wide finance access required.' USING ERRCODE='42501';
  END IF;
  SELECT * INTO frame FROM public.financial_periods WHERE id=p_period AND company_id=p_company;
  IF NOT FOUND THEN RAISE EXCEPTION 'Period unavailable.' USING ERRCODE='42501'; END IF;
  SELECT count(*) INTO pending FROM public.business_records r WHERE r.company_id=p_company AND r.module='finance_journal'
    AND r.status IN ('draft','submitted','approved') AND r.record_date BETWEEN frame.starts_on AND frame.ends_on;
  pending := pending + (SELECT count(*) FROM public.journal_entries j WHERE j.company_id=p_company
    AND j.status='draft' AND j.entry_date BETWEEN frame.starts_on AND frame.ends_on);
  SELECT count(*) INTO imbalanced FROM (
    SELECT j.id FROM public.journal_entries j LEFT JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id
    WHERE j.company_id=p_company AND j.status='posted' AND j.entry_date BETWEEN frame.starts_on AND frame.ends_on
    GROUP BY j.id HAVING coalesce(sum(l.debit_amount),0)<=0 OR sum(l.debit_amount) IS DISTINCT FROM sum(l.credit_amount)
  ) imbalance;
  RETURN jsonb_build_object('locked',frame.locked,'pending',pending,'imbalanced',imbalanced,
    'receivables',CASE WHEN frame.ends_on<=current_date THEN public.preview_receivable_control(p_company,frame.ends_on) END,
    'outstanding_controls',jsonb_build_array('payables','inventory','bank','accountant_approval'));
END $$;
REVOKE ALL ON FUNCTION public.preview_receivable_control(uuid,date),public.preview_financial_close(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.preview_receivable_control(uuid,date),public.preview_financial_close(uuid,uuid) TO authenticated;
COMMIT;
