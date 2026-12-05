import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createCanonicalDatabase } from '../inspection/canonical-catalog.mjs';

const directory = new URL('../../supabase/migrations/', import.meta.url);
const { db } = await createCanonicalDatabase();
const sql = name => readFile(new URL(name, directory), 'utf8');
try {
  // Simulate a legacy table absent on fresh installations, including broad defaults.
  await db.exec('CREATE TABLE IF NOT EXISTS public.kv_store_49449ec8(key text PRIMARY KEY,value jsonb);');
  await db.exec('GRANT ALL ON public.kv_store_49449ec8 TO anon,authenticated,service_role');
  const privileges = async () => (await db.query(`SELECT
    has_table_privilege('anon','public.kv_store_49449ec8','SELECT') AS anon,
    has_table_privilege('authenticated','public.kv_store_49449ec8','TRUNCATE') AS truncate,
    has_table_privilege('service_role','public.kv_store_49449ec8','INSERT') AS server`)).rows[0];
  assert.deepEqual(await privileges(), { anon:true, truncate:true, server:true });
  for (let attempt=0; attempt<2; attempt++) {
    await db.exec(await sql('20261129000100_revoke_internal_table_client_grants.sql'));
    await db.exec(await sql('20261130000100_add_internal_table_client_deny_policies.sql'));
  }
  assert.deepEqual(await privileges(), { anon:false, truncate:false, server:true });
  const policies = (await db.query(`SELECT tablename,permissive,cmd FROM pg_policies
    WHERE policyname='erpx_internal_client_deny' ORDER BY tablename`)).rows;
  assert.deepEqual(policies,['integration_usage','kv_store_49449ec8'].map(tablename=>({tablename,permissive:'RESTRICTIVE',cmd:'ALL'})));
  await db.exec(`SET ROLE service_role; INSERT INTO public.kv_store_49449ec8 VALUES ('qa','{"synthetic":true}'); RESET ROLE;`);
  await db.exec('SET ROLE authenticated');
  await assert.rejects(db.query('SELECT * FROM public.kv_store_49449ec8'), {code:'42501'});
  await db.exec('RESET ROLE');
  assert.deepEqual((await db.query('SELECT value FROM public.kv_store_49449ec8')).rows,[{value:{synthetic:true}}]);
  await db.exec(await sql('20261129000200_restrict_advisor_confirmed_grants.sql'));
  const {rows:[advisor]} = await db.query(`SELECT
    has_table_privilege('anon','public.notifications','INSERT') AS anon,
    has_table_privilege('authenticated','public.notifications','INSERT') AS client,
    has_table_privilege('service_role','public.notifications','INSERT') AS server,
    has_function_privilege('authenticated','public.business_can_access(uuid,text,boolean)','EXECUTE') AS business,
    (SELECT count(*)::int FROM pg_policies WHERE policyname IN ('System can create notifications','System can insert audit logs')) AS policies`);
  assert.deepEqual(advisor,{anon:false,client:false,server:true,business:true,policies:0});
  console.log('PASS clean replay, absent legacy tables, repeated changes, client denial, and service-role KV access');
} finally { await db.close(); }
