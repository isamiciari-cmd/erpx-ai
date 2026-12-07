BEGIN;
-- Restores two demonstrated security/upgrade regressions. No business data,
-- account mapping, financial journal or historical migration is rewritten.
CREATE OR REPLACE FUNCTION public.update_company_settings(p_company_id uuid,p_name text,p_legal_name text,p_tax_id text,p_currency text,p_timezone text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_old public.companies%ROWTYPE;v_new public.companies%ROWTYPE;
BEGIN
 SELECT * INTO v_old FROM public.companies WHERE id=p_company_id FOR UPDATE;
 IF NOT FOUND OR v_old.status IS DISTINCT FROM 'active' OR NOT EXISTS(
   SELECT FROM public.users u JOIN public.roles r ON r.id=u.role_id
   WHERE u.id=auth.uid() AND u.company_id=p_company_id AND u.status='active'
     AND public.get_user_company_id()=p_company_id AND(r.company_id IS NULL OR r.company_id=u.company_id)
     AND coalesce(to_jsonb(r)->>'status','active')='active' AND r.name IN('admin','owner','super_admin')
 ) THEN RAISE EXCEPTION 'Company administrator required' USING ERRCODE='42501'; END IF;
 IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 255 OR p_currency IS NULL OR p_currency!~'^[A-Z]{3}$'
   OR p_timezone IS NULL OR NOT EXISTS(SELECT FROM pg_catalog.pg_timezone_names WHERE name=p_timezone) THEN
   RAISE EXCEPTION 'Invalid company details' USING ERRCODE='22023'; END IF;
 IF v_old.currency IS DISTINCT FROM p_currency AND EXISTS(SELECT FROM public.invoices WHERE company_id=p_company_id) THEN
   RAISE EXCEPTION 'Cannot change the base currency after invoices exist' USING ERRCODE='22023'; END IF;
 UPDATE public.companies SET name=btrim(p_name),legal_name=nullif(btrim(p_legal_name),''),tax_id=nullif(btrim(p_tax_id),''),
   currency=p_currency,timezone=p_timezone,updated_at=now() WHERE id=p_company_id RETURNING * INTO v_new;
 INSERT INTO public.company_setting_events(company_id,actor_id,before_data,after_data) VALUES(p_company_id,auth.uid(),to_jsonb(v_old),to_jsonb(v_new));
 RETURN to_jsonb(v_new);
END $$;
REVOKE ALL ON FUNCTION public.update_company_settings(uuid,text,text,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.update_company_settings(uuid,text,text,text,text,text) TO authenticated;

-- Timestamp helpers have no unqualified application objects. Pin resolution
-- without changing their existing trigger bodies, owners or EXECUTE grants.
ALTER FUNCTION public.update_updated_at_column() SET search_path='';
ALTER FUNCTION public.set_updated_at() SET search_path='';

-- Fresh canonical installations do not install the optional automatic item-code
-- feature. A verified legacy installation may already have this exact trigger.
-- Accept only the reviewed implementation, and bind its sequence explicitly.
DO $$
DECLARE routine regprocedure:=to_regprocedure('public.generate_product_item_code()');definition text;body text;expected text;hardened text;normalized text;expected_normalized text;hardened_normalized text;
BEGIN
 IF routine IS NULL THEN RETURN; END IF;
 SELECT prosrc INTO body FROM pg_proc WHERE oid=routine AND prorettype='pg_catalog.trigger'::regtype;
 expected:=$reviewed$BEGIN
   IF NEW.item_code IS NULL OR btrim(NEW.item_code)='' THEN
     NEW.item_code:='ITM-'||extract(year from current_date)::integer::text||'-'||lpad(nextval('product_item_code_seq')::text,6,'0');
   END IF;
   RETURN NEW;
 END$reviewed$;
 hardened:=replace(expected,'nextval(''product_item_code_seq'')','pg_catalog.nextval(''public.product_item_code_seq''::pg_catalog.regclass)');
 -- Preserve quoted literal bytes: case/whitespace inside the ITM prefix or
 -- sequence name is meaningful. Only unquoted tokens are case-insensitive.
 -- The reviewed grammar has no quoted identifiers, comments or dollar strings.
 IF body IS NULL OR body~'"|--|/\*|\$' THEN
   RAISE EXCEPTION 'Unrecognized optional item-code trigger; review its definition before hardening.' USING ERRCODE='55000';
 END IF;
 SELECT rtrim(string_agg(coalesce(part[1],lower(part[2])),'' ORDER BY ordinal),';') INTO normalized
 FROM regexp_matches(body,$token$('(?:[^']|'')*')|([^'[:space:]]+)$token$,'g') WITH ORDINALITY AS token(part,ordinal);
 SELECT rtrim(string_agg(coalesce(part[1],lower(part[2])),'' ORDER BY ordinal),';') INTO expected_normalized
 FROM regexp_matches(expected,$token$('(?:[^']|'')*')|([^'[:space:]]+)$token$,'g') WITH ORDINALITY AS token(part,ordinal);
 SELECT rtrim(string_agg(coalesce(part[1],lower(part[2])),'' ORDER BY ordinal),';') INTO hardened_normalized
 FROM regexp_matches(hardened,$token$('(?:[^']|'')*')|([^'[:space:]]+)$token$,'g') WITH ORDINALITY AS token(part,ordinal);
 IF normalized IS DISTINCT FROM expected_normalized AND normalized IS DISTINCT FROM hardened_normalized THEN
   RAISE EXCEPTION 'Unrecognized optional item-code trigger; review its definition before hardening.' USING ERRCODE='55000';
 END IF;
 IF to_regclass('public.product_item_code_seq') IS NULL THEN RAISE EXCEPTION 'The reviewed public item-code sequence is missing.' USING ERRCODE='55000'; END IF;
 -- Replace the complete verified body, including already hardened variants.
 -- Case/format differences cannot leave an unqualified NEXTVAL behind.
 definition:=pg_get_functiondef(routine);
 IF position(body IN definition)=0 THEN RAISE EXCEPTION 'Cannot locate verified item-code function body.' USING ERRCODE='55000'; END IF;
 EXECUTE replace(definition,body,hardened);
 ALTER FUNCTION public.generate_product_item_code() SET search_path='';
END $$;
COMMIT;
