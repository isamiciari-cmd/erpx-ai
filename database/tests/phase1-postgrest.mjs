import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { openLocalReceiptPostgres } from './assistant-receipt-postgres.mjs';

const binary = process.env.ERPX_QA_POSTGREST_BINARY;
if (!binary) throw new Error('ERPX_QA_POSTGREST_BINARY required');
const db = await openLocalReceiptPostgres();
let service;
try {
  const password = randomUUID();
  const key = randomBytes(36).toString('base64url');
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE ROLE qa_api LOGIN NOINHERIT PASSWORD '${password}';
    GRANT anon, authenticated TO qa_api;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),
        nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
    $$;
    GRANT USAGE ON SCHEMA auth TO authenticated,anon;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO authenticated,anon,service_role;
  `);
  const migrations = new URL('../../supabase/migrations/', import.meta.url);
  for (const file of (await readdir(migrations)).filter(file => file.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(file,migrations),'utf8'));
  }
  const companies = [randomUUID(),randomUUID()];
  for (const company of companies) {
    await db.query("INSERT INTO public.companies(id,name) VALUES($1,'Synthetic')",[company]);
    await db.query("INSERT INTO public.product_categories(company_id,name) VALUES($1,'Category')",[company]);
    await db.query("INSERT INTO public.leave_types(company_id,name,code) VALUES($1,'Leave','QA')",[company]);
  }
  const actors = [];
  for (const role of ['owner','admin','accountant','branch_manager','cashier','inventory_staff','viewer','base_member']) {
    for (const company of companies) {
      const id = randomUUID();
      const assignment = randomUUID();
      const email = id+'@qa.test';
      await db.query("INSERT INTO public.roles(id,company_id,name,permissions) VALUES($1,$2,$3,$4)",
        [assignment,company,role,role === 'admin' ? {all:true} : {}]);
      await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)',[id,email]);
      await db.query('INSERT INTO public.users(id,company_id,role_id,email) VALUES($1,$2,$3,$4)',[id,company,assignment,email]);
      actors.push({id,company,role});
    }
  }
  const listener = createServer().listen(0,'127.0.0.1');
  await once(listener,'listening');
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('PGRST_')));
  service = spawn(binary,[],{env:{
    ...env,
    PGRST_DB_URI: `postgresql://qa_api:${password}@127.0.0.1:${db.pool.options.port}/postgres`,
    PGRST_DB_SCHEMAS:'public', PGRST_DB_ANON_ROLE:'anon', PGRST_JWT_SECRET:key,
    PGRST_SERVER_HOST:'127.0.0.1', PGRST_SERVER_PORT:String(port),
  },stdio:['ignore','ignore','pipe'],windowsHide:true});
  let launchError;
  let startup = '';
  service.on('error',error => { launchError = error.code; });
  service.stderr.on('data',data => {
    startup = (startup + data.toString().replaceAll(password,'[redacted]').replaceAll(key,'[redacted]')).slice(-1500);
  });
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = (id,expires) => {
    const content = encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:id,role:'authenticated',exp:expires});
    return content+'.'+createHmac('sha256',key).update(content).digest('base64url');
  };
  const now = Math.floor(Date.now()/1000);
  const api = async (path,id,{method='GET',body,expires=now+600}={}) => {
    const headers = {'Content-Type':'application/json',Prefer:'return=representation'};
    if (id) headers.Authorization = 'Bearer '+token(id,expires);
    const response = await fetch(`http://127.0.0.1:${port}/${path}`,{method,headers,body:JSON.stringify(body),signal:AbortSignal.timeout(2500)});
    return {status:response.status, rows:await response.json()};
  };
  let ready = false;
  let probe;
  for (let attempt=0;attempt<40&&!launchError&&!ready;attempt++) {
    try {
      const result = await api('product_categories',actors[0].id);
      probe = [result.status,result.rows?.code,result.rows?.message].join(' ');
      ready = result.status === 200;
    } catch (error) { probe = error.cause?.code ?? error.name; }
    if (!ready) await delay(150);
  }
  assert.ok(ready, 'PostgREST did not start: '+(launchError ?? probe)+' '+startup);
  for (const table of ['leave_types','product_categories']) {
    for (const {id,company} of actors) {
      const foreign = companies.find(other => other !== company);
      const own = await api(table+'?select=company_id',id);
      assert.deepEqual(own,{status:200,rows:[{company_id:company}]});
      for (const method of ['GET','PATCH','DELETE']) {
        const response = await api(table+'?company_id=eq.'+foreign,id,{method,body:method==='PATCH'?{name:'Denied'}:undefined});
        const denied = (response.status === 200 && response.rows.length === 0) ||
          (response.status === 403 && response.rows.code === '42501');
        assert.ok(denied, `${table} ${method}: unexpected ${response.status}`);
      }
      assert.equal((await api(table,id,{method:'POST',body:{company_id:foreign,name:'Denied',...(table==='leave_types'?{code:'NO'}:{})}})).status,403);
    }
    assert.equal((await api(table,null)).status,401);
    assert.equal((await api(table,actors[0].id,{expires:now-300})).status,401);
    assert.equal((await db.query(`SELECT count(*)::int AS count FROM public.${table}`)).rows[0].count,2);
  }
  console.log('PASS PostgREST: 16 synthetic sessions, 2 companies, 2 reference tables, 160 authenticated CRUD probes, 4 anonymous/expired probes');
  const stopped = once(service,'exit');
  service.kill();
  await stopped;
  const restoreSeconds = await db.restoreCold(async restored => {
    const {rows:[catalog]} = await restored.query(`SELECT
      (SELECT count(*)::int FROM auth.users) AS identities,
      (SELECT count(*)::int FROM public.product_categories) AS categories,
      (SELECT count(*)::int FROM public.leave_types) AS leave_types,
      (SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN
        ('public.product_categories'::regclass,'public.leave_types'::regclass)) AS rls,
      has_table_privilege('authenticated','public.product_categories','SELECT') AS grant_preserved`);
    assert.deepEqual(catalog,{identities:16,categories:2,leave_types:2,rls:true,grant_preserved:true});
  });
  console.log(JSON.stringify({backup:'native PostgreSQL cold-copy',restoreAndVerificationSeconds:restoreSeconds}));
} finally {
  if (service?.pid && service.exitCode===null) {
    const stopped=once(service,'exit');
    service.kill();
    await stopped;
  }
  await db.close();
}
