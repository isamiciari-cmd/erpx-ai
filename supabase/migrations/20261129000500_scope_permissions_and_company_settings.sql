BEGIN;

-- The hosted RBAC lookup is absent on canonical installations without user_roles.
DO $migration$
BEGIN
  IF to_regprocedure('public.get_user_permissions(uuid)') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION public.get_user_permissions(p_user_id uuid)
    RETURNS TABLE(permission_key text,permission_name text,category text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $function$
     WITH rs AS (SELECT r.*
       FROM public.users u JOIN public.roles r
         ON (r.id=u.role_id OR EXISTS (
           SELECT 1 FROM public.user_roles ur WHERE ur.user_id=u.id AND ur.role_id=r.id
         ))
       WHERE u.id=p_user_id AND p_user_id=auth.uid()
         AND u.company_id=public.get_user_company_id()
         AND (r.company_id IS NULL OR r.company_id=u.company_id)
         AND coalesce(to_jsonb(r)->>'status','active')='active'),
     keys AS (
     SELECT p.permission_key::text AS key FROM rs JOIN public.role_permissions rp ON rp.role_id=rs.id JOIN public.permissions p ON p.id=rp.permission_id
     UNION SELECT e.key FROM rs CROSS JOIN LATERAL jsonb_each(coalesce(rs.permissions,'{}')) e WHERE e.value='true'::jsonb AND e.key NOT IN ('all','read')
     UNION SELECT c||'.'||a FROM rs CROSS JOIN unnest(ARRAY['dashboard','users','finance','hr','inventory','sales','purchases','pos','reports','settings']) c CROSS JOIN unnest(ARRAY['view','create','update','delete','export']) a WHERE rs.permissions->>'all'='true' OR rs.permissions->>c='true' OR rs.name IN ('owner','super_admin','admin') OR (rs.permissions->>'read'='true' AND a='view') OR (rs.name='cashier' AND c='pos')
     UNION SELECT 'audit.view' FROM rs WHERE rs.permissions->>'all'='true' OR rs.name IN ('owner','super_admin','admin')
     ) SELECT DISTINCT key,key,split_part(key,'.',1) FROM keys;
    $function$;
  END IF;
END;
$migration$;

CREATE OR REPLACE FUNCTION public.update_company_settings(
  p_company_id uuid, p_name text, p_legal_name text, p_tax_id text,
  p_currency text, p_timezone text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $function$
DECLARE
  v_old public.companies;
  v_new public.companies;
BEGIN
  IF p_company_id IS DISTINCT FROM public.get_user_company_id() OR NOT EXISTS (
    SELECT 1 FROM public.users u JOIN public.roles r ON r.id=u.role_id
    WHERE u.id=auth.uid() AND u.company_id=p_company_id AND u.status='active'
      AND (r.company_id IS NULL OR r.company_id=u.company_id)
      AND r.name IN ('admin','owner','super_admin')
  ) THEN
    RAISE EXCEPTION 'Company administrator required';
  END IF;

  IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 255
    OR p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$' OR p_timezone IS NULL
    OR NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name=p_timezone) THEN
    RAISE EXCEPTION 'Invalid company details';
  END IF;
  SELECT * INTO v_old FROM public.companies WHERE id=p_company_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Company not found'; END IF;
  IF v_old.currency IS DISTINCT FROM p_currency AND EXISTS (
    SELECT 1 FROM public.invoices WHERE company_id=p_company_id
  ) THEN
    RAISE EXCEPTION 'Cannot change the base currency after invoices exist';
  END IF;
  UPDATE public.companies
  SET name=btrim(p_name),legal_name=nullif(btrim(p_legal_name),''),
      tax_id=nullif(btrim(p_tax_id),''),currency=p_currency,
      timezone=p_timezone,updated_at=now()
  WHERE id=p_company_id RETURNING * INTO v_new;
  INSERT INTO public.company_setting_events(company_id,actor_id,before_data,after_data)
  VALUES(p_company_id,auth.uid(),to_jsonb(v_old),to_jsonb(v_new));
  RETURN to_jsonb(v_new);
END;
$function$;

COMMIT;
