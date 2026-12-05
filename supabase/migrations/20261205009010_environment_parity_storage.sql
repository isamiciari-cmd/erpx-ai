-- Private document storage for the isolated canonical stack.
-- PGlite has no Storage schema: that path is explicitly NOT Storage acceptance.
BEGIN;
CREATE SCHEMA IF NOT EXISTS erpx_private;
REVOKE ALL ON SCHEMA erpx_private FROM PUBLIC,anon;
GRANT USAGE ON SCHEMA erpx_private TO authenticated,service_role;
CREATE OR REPLACE FUNCTION erpx_private.storage_object_access(object_name text,p_write boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE company uuid; branch uuid;
BEGIN
 IF object_name IS NULL OR length(object_name)>1024 OR object_name ~ '(^|/)\.\.?(/|$)'
   OR split_part(object_name,'/',1) !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
   OR split_part(object_name,'/',2) !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
   OR split_part(object_name,'/',3)='' THEN RETURN false; END IF;
 company:=split_part(object_name,'/',1)::uuid; branch:=split_part(object_name,'/',2)::uuid;
 RETURN company=public.get_user_company_id()
   AND public.business_can_access(company,'documents',p_write)
   AND EXISTS(SELECT 1 FROM public.users u JOIN public.branches b ON b.id=branch AND b.company_id=company
     WHERE u.id=auth.uid() AND u.status='active' AND b.status='active' AND (u.branch_id IS NULL OR u.branch_id=branch));
END $$;
REVOKE ALL ON FUNCTION erpx_private.storage_object_access(text,boolean) FROM PUBLIC,anon;
-- RLS needs EXECUTE. The private schema is excluded from the REST API schemas.
GRANT EXECUTE ON FUNCTION erpx_private.storage_object_access(text,boolean) TO authenticated,service_role;
DO $$ BEGIN
 IF to_regclass('storage.objects') IS NULL OR to_regclass('storage.buckets') IS NULL THEN
   RAISE NOTICE 'Storage platform schema absent: Storage API acceptance remains required';
   RETURN;
 END IF;
 INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 VALUES('erpx-private-documents','erpx-private-documents',false,1048576,ARRAY['text/plain','application/pdf','image/png','image/jpeg'])
 ON CONFLICT(id) DO NOTHING;
 IF EXISTS(SELECT 1 FROM storage.buckets WHERE id='erpx-private-documents' AND public) THEN
   RAISE EXCEPTION 'Refuse to reuse a public document bucket';
 END IF;
 CREATE POLICY erpx_document_bucket_read ON storage.buckets FOR SELECT TO authenticated
 USING(id='erpx-private-documents' AND public.get_user_company_id() IS NOT NULL);
 CREATE POLICY erpx_document_read ON storage.objects FOR SELECT TO authenticated
 USING(bucket_id='erpx-private-documents' AND erpx_private.storage_object_access(name,false));
 CREATE POLICY erpx_document_insert ON storage.objects FOR INSERT TO authenticated
 WITH CHECK(bucket_id='erpx-private-documents' AND erpx_private.storage_object_access(name,true)
   AND coalesce(to_jsonb(objects)->>'owner_id',to_jsonb(objects)->>'owner')=auth.uid()::text);
 CREATE POLICY erpx_document_update ON storage.objects FOR UPDATE TO authenticated
 USING(bucket_id='erpx-private-documents' AND erpx_private.storage_object_access(name,true)
   AND coalesce(to_jsonb(objects)->>'owner_id',to_jsonb(objects)->>'owner')=auth.uid()::text)
 WITH CHECK(bucket_id='erpx-private-documents' AND erpx_private.storage_object_access(name,true)
   AND coalesce(to_jsonb(objects)->>'owner_id',to_jsonb(objects)->>'owner')=auth.uid()::text);
 CREATE POLICY erpx_document_delete ON storage.objects FOR DELETE TO authenticated
 USING(bucket_id='erpx-private-documents' AND erpx_private.storage_object_access(name,true)
   AND coalesce(to_jsonb(objects)->>'owner_id',to_jsonb(objects)->>'owner')=auth.uid()::text);
END $$;
COMMIT;
