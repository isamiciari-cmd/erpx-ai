import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createCanonicalDatabase} from '../inspection/canonical-catalog.mjs';
const {db}=await createCanonicalDatabase();
const id=Object.fromEntries(['company','other','branch','otherBranch','foreignBranch','admin','viewer','stranger','role','viewerRole','extraRole','file'].map(key=>[key,randomUUID()]));
let checks=0;
const test=async(name,run)=>{await run();checks++;console.log('PASS '+name);};
const one=async(sql,params=[]) => (await db.query(sql,params)).rows[0];
const actor=async(uid,run)=>{await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[uid]);await db.exec('SET ROLE authenticated');try{return await run();}finally{await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false)");}};
try {
 await db.query("INSERT INTO public.companies(id,name) VALUES($1,'Synthetic A'),($2,'Synthetic B')",[id.company,id.other]);
 await db.query("INSERT INTO public.branches(id,company_id,name,code) VALUES($1,$2,'A','A'),($3,$2,'B','B'),($4,$5,'Foreign','F')",[id.branch,id.company,id.otherBranch,id.foreignBranch,id.other]);
 await db.query("INSERT INTO public.roles(id,company_id,name,permissions) VALUES($1,$2,'parity_admin','{\"all\":true}'),($3,$2,'viewer','{\"read\":true}'),($4,$2,'stale_extra','{\"all\":true}')",[id.role,id.company,id.viewerRole,id.extraRole]);
 for(const uid of [id.admin,id.viewer,id.stranger]) await db.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())',[uid,uid+'@example.test']);
 await db.query("INSERT INTO public.users(id,company_id,branch_id,role_id,email) VALUES($1,$2,$3,$4,$5),($6,$2,$3,$7,$8)",[id.admin,id.company,id.branch,id.role,id.admin+'@example.test',id.viewer,id.viewerRole,id.viewer+'@example.test']);
 await test('identity bridge mirrors canonical users and one-company tenant IDs',async()=>{
  assert.equal((await one('SELECT count(*)::int n FROM public.profiles')).n,2);
  assert.equal((await one('SELECT tenant_id FROM public.companies WHERE id=$1',[id.company])).tenant_id,id.company);
  assert.equal((await one('SELECT count(*)::int n FROM public.user_roles')).n,2);
 });
 await test('role and permission RPCs enforce self identity only',async()=>{
  await actor(id.admin,async()=>{assert.equal((await db.query('SELECT * FROM public.get_user_roles($1)',[id.admin])).rows[0].role_name,'parity_admin');assert.deepEqual((await db.query('SELECT * FROM public.get_user_roles($1)',[id.viewer])).rows,[]);assert.deepEqual((await db.query('SELECT * FROM public.get_user_permissions($1)',[id.viewer])).rows,[]);});
 });
 await test('extra legacy links do not elevate primary-role permissions',async()=>{
  await db.query('INSERT INTO public.user_roles VALUES($1,$2)',[id.viewer,id.extraRole]);
  await actor(id.viewer,async()=>{assert.deepEqual((await db.query('SELECT role_name FROM public.get_user_roles($1)',[id.viewer])).rows,[{role_name:'viewer'}]);assert.ok(!(await db.query('SELECT permission_key FROM public.get_user_permissions($1)',[id.viewer])).rows.some(r=>r.permission_key==='finance.create'));});
 });
 await test('demotion removes mirrored old role and affects the same SQL session immediately',async()=>{
  await db.query('UPDATE public.users SET role_id=$1 WHERE id=$2',[id.viewerRole,id.admin]);
  assert.equal(await one('SELECT role_id FROM public.user_roles WHERE user_id=$1 AND role_id=$2',[id.admin,id.role]),undefined);
  await actor(id.admin,async()=>assert.equal((await one("SELECT public.business_can_access($1,'finance_journal',true) allowed",[id.company])).allowed,false));
  await db.query('UPDATE public.users SET role_id=$1 WHERE id=$2',[id.role,id.admin]);
 });
 await test('inactive roles and inactive tenants fail closed',async()=>{
  for(const table of ['roles','tenants']) {const target=table==='roles'?id.role:id.company;await db.query(`UPDATE public.${table} SET status='inactive' WHERE id=$1`,[target]);await actor(id.admin,async()=>assert.equal((await one('SELECT public.get_user_company_id() company')).company,null));await db.query(`UPDATE public.${table} SET status='active' WHERE id=$1`,[target]);}
 });
 await test('unauthorized real-identity placeholder cannot bootstrap privilege from missing ERP membership',async()=>{await actor(id.stranger,async()=>assert.deepEqual((await db.query('SELECT * FROM public.get_user_roles($1)',[id.stranger])).rows,[]));});
 await test('all legacy membership tables deny direct authenticated mutation',async()=>{
  await actor(id.admin,async()=>{for(const table of ['profiles','tenants','permissions','role_permissions','user_roles','user_tenants']) assert.equal((await one('SELECT has_table_privilege(current_user,$1,\'INSERT\') allowed',['public.'+table])).allowed,false);await assert.rejects(db.query('INSERT INTO public.user_roles VALUES($1,$2)',[id.admin,id.extraRole]),{code:'42501'});});
 });
 await test('KV remains service-only and new trigger functions cannot be invoked by clients',async()=>{
  await db.exec("SET ROLE service_role; INSERT INTO public.kv_store_49449ec8 VALUES('synthetic','{\"test\":true}'); RESET ROLE;");
  await actor(id.admin,async()=>{await assert.rejects(db.query('SELECT * FROM public.kv_store_49449ec8'),{code:'42501'});assert.equal((await one("SELECT has_function_privilege('authenticated','public.erpx_mirror_user_identity()','EXECUTE') allowed")).allowed,false);});
 });
 await test('storage path helper rejects malformed, foreign-company and foreign-branch keys',async()=>{
  await actor(id.admin,async()=>{for(const key of ['bad',`../${id.branch}/x`,`${id.other}/${id.foreignBranch}/x`,`${id.company}/${id.otherBranch}/x`]) assert.equal((await one('SELECT erpx_private.storage_object_access($1,true) allowed',[key])).allowed,false);assert.equal((await one('SELECT erpx_private.storage_object_access($1,true) allowed',[`${id.company}/${id.branch}/x`])).allowed,true);});
 });
 // Platform-shaped SQL contract only. Actual GoTrue/Storage API evidence is a
 // separate local-supabase-acceptance.mjs run; this does not claim object I/O.
 await db.exec(`CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]); CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text,owner_id text); ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;GRANT USAGE ON SCHEMA storage TO authenticated;GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO authenticated;GRANT SELECT ON storage.buckets TO authenticated;`);
 await db.exec(await readFile(new URL('../../supabase/migrations/20261205009010_environment_parity_storage.sql',import.meta.url),'utf8'));
 const key=`${id.company}/${id.branch}/${id.file}.txt`;
 await test('storage SQL policies allow authorized upload/read and preserve private bucket',async()=>{
  assert.equal((await one("SELECT public FROM storage.buckets WHERE id='erpx-private-documents'")).public,false);
  await actor(id.admin,async()=>{await db.query("INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES('erpx-private-documents',$1,$2)",[key,id.admin]);assert.equal((await db.query('SELECT name FROM storage.objects')).rows.length,1);});
  await actor(id.viewer,async()=>assert.equal((await db.query('SELECT name FROM storage.objects')).rows.length,1));
 });
 await test('storage SQL policies deny forged ownership and read-only writes',async()=>{
  await actor(id.admin,async()=>await assert.rejects(db.query("INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES('erpx-private-documents',$1,$2)",[key+'other',id.viewer]),{code:'42501'}));
  await actor(id.viewer,async()=>{await assert.rejects(db.query("INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES('erpx-private-documents',$1,$2)",[key+'readonly',id.viewer]),{code:'42501'});assert.equal((await db.query('DELETE FROM storage.objects WHERE name=$1',[key])).affectedRows,0);});
 });
 await test('storage SQL policies deny another assigned branch and allow only owned deletion',async()=>{
  await db.query('UPDATE public.users SET branch_id=$1 WHERE id=$2',[id.otherBranch,id.admin]);await actor(id.admin,async()=>assert.equal((await db.query('SELECT name FROM storage.objects')).rows.length,0));
  await db.query('UPDATE public.users SET branch_id=$1 WHERE id=$2',[id.branch,id.admin]);await actor(id.admin,async()=>assert.equal((await db.query('DELETE FROM storage.objects WHERE name=$1',[key])).affectedRows,1));
 });
 const customer=randomUUID(), invoiceA=randomUUID(), invoiceB=randomUUID();
 await db.query("INSERT INTO public.customers(id,company_id,customer_code,company_name) VALUES($1,$2,'BRANCH-QA','Branch fixture')",[customer,id.company]);
 await db.query("INSERT INTO public.invoices(id,company_id,branch_id,customer_id,invoice_number,issue_date,due_date,total_amount,status,created_by) VALUES($1,$2,$3,$4,'BRANCH-A',current_date,current_date+1,100,'draft',$5),($6,$2,$7,$4,'BRANCH-B',current_date,current_date+1,100,'draft',$5)",[invoiceA,id.company,id.branch,customer,id.admin,invoiceB,id.otherBranch]);
 await db.query("INSERT INTO public.invoice_lines(invoice_id,description,quantity,unit_price,line_total,line_number,vat_rate) VALUES($1,'A',1,100,100,1,0),($2,'B',1,100,100,1,0)",[invoiceA,invoiceB]);
 await test('branch RLS hides foreign-branch headers and parent invoice lines',async()=>{
  await actor(id.admin,async()=>{assert.equal((await db.query("UPDATE public.invoices SET notes='Owned edit' WHERE id=$1",[invoiceA])).affectedRows,1);assert.deepEqual((await db.query('SELECT id FROM public.invoices')).rows,[{id:invoiceA}]);assert.deepEqual((await db.query('SELECT invoice_id FROM public.invoice_lines')).rows,[{invoice_id:invoiceA}]);});
 });
 await test('branch header cannot be moved and cross-branch issue or receipt RPC fails before replay',async()=>{
  await actor(id.admin,async()=>{await assert.rejects(db.query('UPDATE public.invoices SET branch_id=$1 WHERE id=$2',[id.otherBranch,invoiceA]),{code:'42501'});await assert.rejects(db.query('SELECT public.issue_invoice($1)',[invoiceB]),{code:'42501'});await assert.rejects(db.query("SELECT public.record_invoice_payment($1,1,'cash','Denied',$2)",[invoiceB,randomUUID()]),{code:'42501'});});
  assert.equal((await one('SELECT count(*)::int n FROM public.journal_entries')).n,0);
 });
 await test('invoice RPC entry guards precede locking, mutations and idempotent returns',async()=>{
  for(const signature of ['public.issue_invoice(uuid)','public.record_invoice_payment(uuid,numeric,text,text,uuid)']) {
   const source=(await one('SELECT pg_get_functiondef($1::regprocedure) source',[signature])).source;
   assert.ok(source.includes('BEGIN\n  PERFORM erpx_private.assert_invoice_scope(p_invoice_id);'));
  }
 });
 await test('companywide user can read both active branches without broadening assigned-branch users',async()=>{
  await db.query('UPDATE public.users SET branch_id=NULL WHERE id=$1',[id.admin]);await actor(id.admin,async()=>assert.equal((await db.query('SELECT id FROM public.invoices')).rows.length,2));await db.query('UPDATE public.users SET branch_id=$1 WHERE id=$2',[id.branch,id.admin]);
 });
 console.log(JSON.stringify({passed:checks,engine:'PGlite',authAcceptance:false,storageObjectApiAcceptance:false,syntheticSqlOnly:true}));
} finally {await db.close();}
