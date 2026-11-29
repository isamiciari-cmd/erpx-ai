BEGIN;
GRANT SELECT ON public.zatca_prepared_standard_documents TO service_role;

CREATE FUNCTION public.record_zatca_simulation_clearance(
  p_company uuid, p_invoice uuid, p_submission uuid, p_status text, p_response jsonb
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_status NOT IN ('accepted','rejected','unknown') THEN
    RAISE EXCEPTION 'Invalid clearance outcome';
  END IF;
  UPDATE public.zatca_submissions SET status=p_status,response=p_response,updated_at=now()
    WHERE id=p_submission AND company_id=p_company AND invoice_id=p_invoice AND environment='simulation' AND status='sending';
  IF NOT FOUND THEN RAISE EXCEPTION 'Clearance claim is no longer active'; END IF;
  IF p_status='accepted' THEN
    UPDATE public.invoices SET clearance_status='cleared',zatca_environment='simulation',
      last_submitted_at=now(),last_response_at=now()
    WHERE id=p_invoice AND company_id=p_company;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invoice scope changed'; END IF;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.record_zatca_simulation_clearance(uuid,uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_zatca_simulation_clearance(uuid,uuid,uuid,text,jsonb) TO service_role;
COMMIT;
