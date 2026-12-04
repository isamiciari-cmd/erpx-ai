import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { createCanonicalDatabase } from '../inspection/canonical-catalog.mjs';

const { db } = await createCanonicalDatabase();
const ids = Object.fromEntries(['a','b','user','role','warehouse','branch','product','request'].map(name => [name, randomUUID()]));
const one = async (database, sql, params) => (await database.query(sql, params)).rows[0];
const activate = async (database, user) => {
  await database.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user ?? '']);
  await database.exec(user ? 'SET ROLE authenticated' : 'SET ROLE anon');
};
let restored;
try {
  const { rows: catalog } = await db.query(`SELECT c.relname, c.relrowsecurity,
    has_table_privilege('anon',c.oid,'SELECT') AS anon_select
    FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p') ORDER BY 1`);
  assert.ok(catalog.length > 0);
  const withoutRls = catalog.filter(row => !row.relrowsecurity);
  assert.deepEqual(withoutRls, []);
  console.log(JSON.stringify({ localTables: catalog.length, withRls: catalog.length - withoutRls.length,
    withoutRls: withoutRls.map(row => row.relname), withoutRlsAnonRead: withoutRls.filter(row => row.anon_select).map(row => row.relname) }));

  const routine = await one(db, `SELECT proconfig,prosecdef,
    has_function_privilege('anon',oid,'execute') AS anon,
    has_function_privilege('authenticated',oid,'execute') AS authenticated
    FROM pg_proc WHERE oid='public.business_can_access(uuid,text,boolean)'::regprocedure`);
  assert.deepEqual(routine.proconfig, ['search_path=""']);
  assert.ok(routine.prosecdef && !routine.anon && routine.authenticated);
  const legacySignature = 'public.complete_pos_sale(uuid,uuid,uuid,uuid,text,jsonb,uuid,numeric,text)';
  await db.exec(`CREATE FUNCTION ${legacySignature} RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
    BEGIN RAISE EXCEPTION 'Use checkout with a stable idempotency key; update the application before completing a sale' USING ERRCODE='22023'; END
  $$;
  REVOKE EXECUTE ON FUNCTION ${legacySignature} FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION ${legacySignature} TO authenticated, service_role;`);
  const legacyAcl=()=>one(db,`SELECT prosecdef,proacl::text FROM pg_proc WHERE oid='${legacySignature}'::regprocedure`);
  const legacyCall="SELECT public.complete_pos_sale(NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid,NULL::text,NULL::jsonb,NULL::uuid,0::numeric,NULL::text)";
  const legacyBefore=await legacyAcl();
  await activate(db,ids.user);
  await assert.rejects(db.query(legacyCall),{code:'22023'});
  await db.exec('RESET ROLE');
  await db.exec(await readFile(new URL('../../supabase/migrations/20261204000200_demote_legacy_checkout_stub.sql',import.meta.url),'utf8'));
  const legacyAfter=await legacyAcl();
  assert.ok(legacyBefore.prosecdef && !legacyAfter.prosecdef);
  assert.equal(legacyBefore.proacl,legacyAfter.proacl);
  await activate(db,ids.user);
  await assert.rejects(db.query(legacyCall),{code:'22023'});
  await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false)");
  console.log('PASS legacy checkout error and ACL preserved after removing SECURITY DEFINER');
  await db.query("INSERT INTO public.companies(id,name) VALUES($1,'Synthetic A'),($2,'Synthetic B')", [ids.a,ids.b]);
  await db.query("INSERT INTO public.branches(id,company_id,name,code) VALUES($1,$2,'Branch A','A')",[ids.branch,ids.a]);
  await db.query("INSERT INTO auth.users(id,email) VALUES($1,'finance@example.test')",[ids.user]);
  await db.query("INSERT INTO public.roles(id,company_id,name,permissions) VALUES($1,$2,'phase1_admin','{\"all\":true}')",[ids.role,ids.a]);
  await db.query("INSERT INTO public.users(id,company_id,role_id,branch_id,email) VALUES($1,$2,$3,$4,'finance@example.test')",[ids.user,ids.a,ids.role,ids.branch]);
  await db.query("INSERT INTO public.warehouses(id,company_id,branch_id,name,code) VALUES($1,$2,$3,'Warehouse A','A')",[ids.warehouse,ids.a,ids.branch]);
  await db.query("INSERT INTO public.products(id,company_id,sku,product_name,unit_price,cost_price) VALUES($1,$2,'SKU','Product A',100,30)",[ids.product,ids.a]);
  for (const [name, fields] of [
    ['leave_types', "(company_id,name,code) VALUES ($1,'Own leave','A'),($2,'Other leave','B')"],
    ['product_categories', "(company_id,name) VALUES ($1,'Own category'),($2,'Other category')"],
  ]) {
    await db.query(`INSERT INTO public.${name}${fields}`,[ids.a,ids.b]);
    await activate(db,ids.user);
    assert.deepEqual((await db.query(`SELECT company_id FROM public.${name}`)).rows,[{company_id:ids.a}]);
    assert.equal((await db.query(`UPDATE public.${name} SET name='Updated' WHERE company_id=$1`,[ids.a])).affectedRows,1);
    assert.equal((await db.query(`UPDATE public.${name} SET name='Denied' WHERE company_id=$1`,[ids.b])).affectedRows,0);
    assert.equal((await db.query(`DELETE FROM public.${name} WHERE company_id=$1`,[ids.b])).affectedRows,0);
    await assert.rejects(db.query(`INSERT INTO public.${name}${name==='leave_types'?"(company_id,name,code) VALUES ($1,'Denied','X')":"(company_id,name) VALUES ($1,'Denied')"}`,[ids.b]),{code:'42501'});
    await db.exec('RESET ROLE');
    await activate(db,null);
    // The policies call a tenant helper with no anonymous EXECUTE grant.
    await assert.rejects(db.query(`SELECT id FROM public.${name}`),{code:'42501'});
    await db.exec('RESET ROLE');
  }
  await activate(db, ids.user);
  const access = async database => {
    const value=await one(database,'SELECT public.business_can_access($1,\'inventory\',true) AS own, public.business_can_access($2,\'inventory\',true) AS foreign_company',[ids.a,ids.b]);
    assert.deepEqual(value,{own:true,foreign_company:false});
  };
  await access(db);
  await db.query("SELECT public.receive_stock($1,$2,$3,10,'phase1 synthetic restore',$4)",[ids.a,ids.product,ids.warehouse,ids.request]);
  await db.exec('RESET ROLE');
  const totals = async database => one(database,`SELECT
    (SELECT quantity_available FROM public.inventory WHERE product_id=$1) AS units,
    (SELECT count(*)::int FROM public.inventory_movements WHERE company_id=$2) AS movements,
    (SELECT count(*)::int FROM public.journal_entries WHERE company_id=$2) AS journals,
    (SELECT sum(debit_amount-credit_amount)::text FROM public.journal_entry_lines l JOIN public.journal_entries e ON e.id=l.journal_entry_id WHERE e.company_id=$2) AS net
  `,[ids.product,ids.a]);
  const expected = await totals(db);
  assert.equal(Number(expected.units),10);
  assert.equal(expected.movements,1);
  assert.equal(expected.journals,1);
  assert.equal(Number(expected.net),0);
  const start=performance.now();
  const archive=await db.dumpDataDir('gzip');
  restored=new PGlite({loadDataDir:archive,extensions:{'uuid-ossp':uuid_ossp,pgcrypto}});
  assert.deepEqual(await totals(restored),expected);
  await activate(restored,ids.user);
  await access(restored);
  await restored.query("SELECT public.receive_stock($1,$2,$3,10,'phase1 synthetic restore',$4)",[ids.a,ids.product,ids.warehouse,ids.request]);
  await restored.exec('RESET ROLE');
  assert.deepEqual(await totals(restored),expected);
  await activate(restored,null);
  await assert.rejects(restored.query("SELECT public.business_can_access($1,'inventory',true)",[ids.a]),{code:'42501'});
  console.log(JSON.stringify({ syntheticRestoreSeconds: (performance.now()-start)/1000, archiveBytes:archive.size, ...expected }));
} finally {
  await restored?.close();
  await db.close();
}
