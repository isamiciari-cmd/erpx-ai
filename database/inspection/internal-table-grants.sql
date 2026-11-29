WITH target(name) AS (
  VALUES ('kv_store_49449ec8'), ('product_batches'), ('product_serial_numbers'),
         ('product_supplier_items'), ('system_settings')
), privilege_names AS (
  SELECT unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']
    || CASE WHEN current_setting('server_version_num')::int >= 170000
            THEN ARRAY['MAINTAIN'] ELSE ARRAY[]::text[] END) AS name
)
SELECT t.name, c.oid IS NOT NULL AS present, c.relrowsecurity AS rls,
       c.relforcerowsecurity AS force_rls, pg_get_userbyid(c.relowner) AS owner,
       (SELECT count(*) FROM pg_policy p WHERE p.polrelid=c.oid) AS policies,
       ARRAY(SELECT format('%s:%s:%s:%s', pg_get_userbyid(a.grantor),
                           CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
                           a.privilege_type, a.is_grantable)
             FROM aclexplode(c.relacl) a ORDER BY 1) AS direct_acl,
       ARRAY(SELECT attname FROM pg_attribute
             WHERE attrelid=c.oid AND attnum>0 AND NOT attisdropped AND attacl IS NOT NULL
             ORDER BY attname) AS columns_with_acl,
       ARRAY(SELECT format('%s:%s', r.rolname, p.name)
             FROM pg_roles r CROSS JOIN privilege_names p
             WHERE r.rolname IN ('anon','authenticated','service_role')
               AND has_table_privilege(r.oid,c.oid,p.name) ORDER BY 1) AS effective,
       ARRAY(SELECT format('%s:%s', r.rolname, p.name)
             FROM pg_roles r CROSS JOIN privilege_names p
             WHERE r.rolname IN ('anon','authenticated','service_role')
               AND has_table_privilege(r.oid,c.oid,p.name || ' WITH GRANT OPTION') ORDER BY 1) AS effective_grant_options,
       ARRAY(SELECT format('%s:%s', r.rolname, parent.rolname)
             FROM pg_roles r CROSS JOIN pg_roles parent
             WHERE r.rolname IN ('anon','authenticated','service_role') AND r.oid<>parent.oid
               AND pg_has_role(r.oid,parent.oid,'USAGE') ORDER BY 1) AS inherited_roles,
       ARRAY(SELECT rolname::text FROM pg_roles
             WHERE rolname IN ('anon','authenticated','service_role') AND rolbypassrls ORDER BY 1) AS bypass_rls
FROM target t
LEFT JOIN pg_class c ON c.oid=to_regclass(format('public.%I', t.name))
ORDER BY t.name;
