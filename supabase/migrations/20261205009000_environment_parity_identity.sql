-- Local canonical parity recovery from the frozen 2026-12-04 metadata.
-- This is NOT a hosted upgrade. No legacy financial rows or broad grants copied.
BEGIN;
CREATE TABLE public.tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL,
  status text DEFAULT 'active', created_at timestamptz DEFAULT now()
);
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE, full_name text, status text DEFAULT 'active',
  created_at timestamptz DEFAULT now()
);
CREATE TABLE public.permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), permission_key text NOT NULL,
  description text, category text, created_at timestamptz DEFAULT now(),
  CONSTRAINT permissions_key_unique UNIQUE(permission_key)
);
CREATE TABLE public.role_permissions (
  role_id uuid REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_id uuid REFERENCES public.permissions(id) ON DELETE CASCADE,
  PRIMARY KEY(role_id,permission_id)
);
CREATE TABLE public.user_roles (
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  role_id uuid REFERENCES public.roles(id) ON DELETE CASCADE,
  PRIMARY KEY(user_id,role_id)
);
CREATE TABLE public.user_tenants (
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  PRIMARY KEY(user_id,tenant_id)
);
CREATE TABLE public.kv_store_49449ec8(key text PRIMARY KEY,value jsonb NOT NULL);
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS tenant_id uuid REFERENCES public.tenants(id);
ALTER TABLE public.roles ADD COLUMN IF NOT EXISTS status text DEFAULT 'active';

-- The primary canonical company/role remains the authority. Legacy links are
-- mirrored metadata, never additional authorizations inferred from client JWTs.
CREATE FUNCTION public.erpx_mirror_company_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' AND auth.uid() IS NOT NULL AND OLD.tenant_id IS DISTINCT FROM NEW.tenant_id THEN
    RAISE EXCEPTION 'Tenant identity is controlled by the server' USING ERRCODE='42501';
  END IF;
  NEW.tenant_id:=coalesce(NEW.tenant_id,NEW.id);
  INSERT INTO public.tenants(id,name,status) VALUES(NEW.tenant_id,NEW.name,NEW.status)
  ON CONFLICT(id) DO UPDATE SET name=excluded.name,status=excluded.status;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.erpx_mirror_company_identity() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER erpx_mirror_company_identity BEFORE INSERT OR UPDATE OF name,status,tenant_id
ON public.companies FOR EACH ROW EXECUTE FUNCTION public.erpx_mirror_company_identity();
INSERT INTO public.tenants(id,name,status) SELECT id,name,status FROM public.companies;
UPDATE public.companies SET tenant_id=id WHERE tenant_id IS NULL;

CREATE FUNCTION public.erpx_mirror_user_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tenant uuid;
BEGIN
  SELECT tenant_id INTO tenant FROM public.companies WHERE id=NEW.company_id;
  IF tenant IS NULL THEN RAISE EXCEPTION 'Company tenant identity required'; END IF;
  INSERT INTO public.profiles(id,email,full_name,status)
    VALUES(NEW.id,NEW.email,btrim(concat_ws(' ',NEW.first_name,NEW.last_name)),NEW.status)
    ON CONFLICT(id) DO UPDATE SET email=excluded.email,full_name=excluded.full_name,status=excluded.status;
  IF TG_OP='UPDATE' AND OLD.company_id IS DISTINCT FROM NEW.company_id THEN
    DELETE FROM public.user_tenants WHERE user_id=OLD.id AND tenant_id=(SELECT tenant_id FROM public.companies WHERE id=OLD.company_id);
  END IF;
  INSERT INTO public.user_tenants(user_id,tenant_id) VALUES(NEW.id,tenant) ON CONFLICT DO NOTHING;
  INSERT INTO public.user_roles(user_id,role_id) VALUES(NEW.id,NEW.role_id) ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.erpx_mirror_user_identity() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER erpx_mirror_user_identity AFTER INSERT OR UPDATE OF email,first_name,last_name,status,company_id,role_id
ON public.users FOR EACH ROW EXECUTE FUNCTION public.erpx_mirror_user_identity();
INSERT INTO public.profiles(id,email,full_name,status)
SELECT id,email,btrim(concat_ws(' ',first_name,last_name)),status FROM public.users;
INSERT INTO public.user_tenants(user_id,tenant_id)
SELECT u.id,c.tenant_id FROM public.users u JOIN public.companies c ON c.id=u.company_id ON CONFLICT DO NOTHING;
INSERT INTO public.user_roles(user_id,role_id) SELECT id,role_id FROM public.users ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.get_user_company_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT u.company_id FROM public.users u JOIN public.companies c ON c.id=u.company_id
 JOIN public.roles r ON r.id=u.role_id JOIN public.tenants t ON t.id=c.tenant_id
 WHERE u.id=auth.uid() AND u.status='active' AND c.status='active' AND t.status='active'
 AND (r.company_id IS NULL OR r.company_id=u.company_id) AND coalesce(r.status,'active')='active';
$$;
REVOKE ALL ON FUNCTION public.get_user_company_id() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_user_company_id() TO authenticated,service_role;

CREATE FUNCTION public.get_user_roles(p_user_id uuid)
RETURNS TABLE(role_name text,display_name text,level integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT r.name::text,coalesce(r.display_name,r.name)::text,
 CASE r.name WHEN 'owner' THEN 1000 WHEN 'developer' THEN 900 WHEN 'super_admin' THEN 800
 WHEN 'admin' THEN 700 WHEN 'manager' THEN 600 WHEN 'accountant' THEN 500
 WHEN 'branch_manager' THEN 500 WHEN 'cashier' THEN 300 WHEN 'viewer' THEN 100 ELSE 200 END
 FROM public.users u JOIN public.roles r ON r.id=u.role_id
 WHERE u.id=p_user_id AND p_user_id=auth.uid() AND u.company_id=public.get_user_company_id();
$$;
CREATE FUNCTION public.get_user_permissions(p_user_id uuid)
RETURNS TABLE(permission_key text,permission_name text,category text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH primary_role AS (
  SELECT r.* FROM public.users u JOIN public.roles r ON r.id=u.role_id
  WHERE u.id=p_user_id AND p_user_id=auth.uid() AND u.company_id=public.get_user_company_id()
 ), keys AS (
  SELECT p.permission_key AS key FROM primary_role r JOIN public.role_permissions rp ON rp.role_id=r.id JOIN public.permissions p ON p.id=rp.permission_id
  UNION SELECT e.key FROM primary_role r CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(r.permissions)='object' THEN r.permissions ELSE '{}'::jsonb END) e
    WHERE e.value='true'::jsonb AND e.key NOT IN ('all','read')
  UNION SELECT module||'.'||action FROM primary_role r
    CROSS JOIN unnest(ARRAY['dashboard','users','finance','hr','inventory','sales','purchases','pos','reports','settings']) module
    CROSS JOIN unnest(ARRAY['view','create','update','delete','export']) action
    WHERE r.permissions->>'all'='true' OR r.permissions->>module='true' OR (r.permissions->>'read'='true' AND action='view')
  UNION SELECT 'audit.view' FROM primary_role r WHERE r.permissions->>'all'='true'
 ) SELECT DISTINCT keys.key,coalesce(p.description,keys.key),coalesce(p.category,split_part(keys.key,'.',1))
 FROM keys LEFT JOIN public.permissions p ON p.permission_key=keys.key;
$$;
REVOKE ALL ON FUNCTION public.get_user_roles(uuid),public.get_user_permissions(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_user_roles(uuid),public.get_user_permissions(uuid) TO authenticated,service_role;

DO $$ DECLARE name text;
BEGIN
 FOREACH name IN ARRAY ARRAY['tenants','profiles','permissions','role_permissions','user_roles','user_tenants','kv_store_49449ec8'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',name);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',name);
  EXECUTE format('GRANT ALL ON public.%I TO service_role',name);
 END LOOP;
END $$;
GRANT SELECT ON public.tenants,public.profiles,public.permissions,public.role_permissions,public.user_roles,public.user_tenants TO authenticated;
CREATE POLICY erpx_profiles_self_read ON public.profiles FOR SELECT TO authenticated
 USING(id=auth.uid() AND public.get_user_company_id() IS NOT NULL);
CREATE POLICY erpx_permissions_read ON public.permissions FOR SELECT TO authenticated USING(public.get_user_company_id() IS NOT NULL);
CREATE POLICY erpx_role_permissions_read ON public.role_permissions FOR SELECT TO authenticated
 USING(public.get_user_company_id() IS NOT NULL AND EXISTS(SELECT 1 FROM public.roles r WHERE r.id=role_id AND (r.company_id IS NULL OR r.company_id=public.get_user_company_id())));
CREATE POLICY erpx_user_roles_read ON public.user_roles FOR SELECT TO authenticated
 USING(user_id=auth.uid() AND public.get_user_company_id() IS NOT NULL AND EXISTS(SELECT 1 FROM public.roles r WHERE r.id=role_id AND (r.company_id IS NULL OR r.company_id=public.get_user_company_id())));
CREATE POLICY erpx_user_tenants_read ON public.user_tenants FOR SELECT TO authenticated
 USING(user_id=auth.uid() AND tenant_id IN(SELECT c.tenant_id FROM public.companies c WHERE c.id=public.get_user_company_id()));
CREATE POLICY erpx_tenant_read ON public.tenants FOR SELECT TO authenticated
 USING(id IN(SELECT c.tenant_id FROM public.companies c WHERE c.id=public.get_user_company_id()));
CREATE POLICY erpx_internal_client_deny ON public.kv_store_49449ec8 AS RESTRICTIVE
 FOR ALL TO anon,authenticated USING(false) WITH CHECK(false);
COMMIT;
