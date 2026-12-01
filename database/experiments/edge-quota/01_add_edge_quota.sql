BEGIN;

CREATE FUNCTION public.consume_edge_integration_quota(p_actor uuid, p_kind text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  company uuid;
  usage_count integer;
BEGIN
  IF p_actor IS NULL OR p_kind IS NULL OR p_kind NOT IN ('ai', 'zatca') THEN
    RAISE EXCEPTION 'Invalid integration access' USING ERRCODE = '42501';
  END IF;

  -- The service supplies the verified session subject. Resolve its current
  -- company, role and branch from database records on every call.
  SELECT u.company_id INTO company
  FROM public.users u
  JOIN public.companies c ON c.id=u.company_id AND c.status='active'
  JOIN public.roles r ON r.id=u.role_id AND (r.company_id IS NULL OR r.company_id=u.company_id)
  LEFT JOIN public.branches b ON b.id=u.branch_id AND b.company_id=u.company_id AND b.status='active'
  WHERE u.id=p_actor AND u.status='active'
    AND coalesce(to_jsonb(r)->>'status', 'active')='active'
    AND (u.branch_id IS NULL OR b.id IS NOT NULL)
    AND (r.name IN ('owner','super_admin','admin','manager','accountant','developer')
      OR (p_kind='ai' AND r.name='cashier' AND b.id IS NOT NULL));
  IF company IS NULL THEN
    RAISE EXCEPTION 'Integration access denied' USING ERRCODE = '42501';
  END IF;

  -- The old and new entry points share the lock and counter during rollout.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_actor::text || ':' || p_kind, 0));
  SELECT count(*) INTO usage_count FROM public.integration_usage
  WHERE user_id=p_actor AND kind=p_kind AND created_at > now()-interval '1 minute';
  IF usage_count >= (CASE WHEN p_kind='ai' THEN 10 ELSE 20 END) THEN
    RAISE EXCEPTION 'Integration rate limit reached' USING ERRCODE = 'PT429';
  END IF;
  INSERT INTO public.integration_usage(user_id,company_id,kind) VALUES(p_actor,company,p_kind);
  DELETE FROM public.integration_usage WHERE user_id=p_actor AND created_at < now()-interval '1 day';
END;
$$;

REVOKE ALL ON FUNCTION public.consume_edge_integration_quota(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_edge_integration_quota(uuid,text) TO service_role;

COMMIT;
