import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';

let entry;
try { entry = import.meta.resolve('@electric-sql/pglite'); }
catch { entry = new URL('../../.tmp/db-validation/node_modules/@electric-sql/pglite/dist/index.js', import.meta.url).href; }
const { PGlite } = await import(entry);
const { uuid_ossp } = await import(new URL('./contrib/uuid_ossp.js', entry));
const { pgcrypto } = await import(new URL('./contrib/pgcrypto.js', entry));
const db = new PGlite({ extensions: { 'uuid-ossp': uuid_ossp, pgcrypto } });
const {policies, grants} = JSON.parse(await readFile(new URL('./fixtures/performance-advisor-policies.json', import.meta.url), 'utf8'));
const tables = [...new Set(policies.map(p => p.tablename))];
const migrations = new URL('../../supabase/migrations/', import.meta.url);
const filename = '20261201000300_split_company_write_policies.sql';
const proposal = await readFile(new URL(filename, migrations), 'utf8');
const lintSource = process.argv[2];
const rules = lintSource && (await readFile(lintSource, 'utf8')).split(/\r?\nunion all\r?\n/);
const lint = rules && ['multiple_permissive_policies','auth_rls_initplan'].map(name => rules.find(part => part.includes("'" + name + "' as name")));
if (lintSource) assert.ok(lint.every(Boolean));
const quote = name => '"' + name.replaceAll('"', '""') + '"';
const table = name => 'public.' + quote(name);
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const cases = {
  branches: f => ({ company_id: f.id, code: 'probe', name: 'Probe' }),
  customers: f => ({ company_id: f.id, customer_code: 'probe', company_name: 'Probe' }),
  departments: f => ({ company_id: f.id, code: 'probe', name: 'Probe' }),
  employees: f => ({ company_id: f.id, user_id: f.staff, employee_number: 'probe', hire_date: '2026-12-01' }),
  attendance: f => ({ company_id: f.id, employee_id: f.employee, attendance_date: '2026-12-01' }),
  inventory: f => ({ product_id: f.product, warehouse_id: f.warehouse }),
  product_categories: f => ({ company_id: f.id, name: 'Probe' }),
  purchase_orders: f => ({ company_id: f.id, supplier_id: f.supplier, po_number: 'probe', po_date: '2026-12-01', total_amount: 1, created_by: f.staff }),
  sales_orders: f => ({ company_id: f.id, customer_id: f.customer, order_number: 'probe', order_date: '2026-12-01', total_amount: 1, created_by: f.staff }),
  suppliers: f => ({ company_id: f.id, supplier_code: 'probe', company_name: 'Probe' }),
  warehouses: f => ({ company_id: f.id, code: 'probe', name: 'Probe' }),
};
const permission = {
  branches: 'admin', customers: 'sales', departments: 'hr', employees: 'hr', attendance: 'hr',
  inventory: 'inventory', product_categories: 'inventory', warehouses: 'inventory',
  purchase_orders: 'purchases', suppliers: 'purchases', sales_orders: 'sales',
};
function insert(name, fields) {
  const columns = Object.keys(fields);
  return [`INSERT INTO ${table(name)} (${columns.map(quote).join(',')}) VALUES (${columns.map((_, i) => '$' + (i + 1)).join(',')})`, Object.values(fields)];
}
async function fixture(name, fields) {
  const id = randomUUID();
  await db.query(...insert(name, { id, ...fields }));
  return id;
}
async function asRole(actor, sql, params = []) {
  await db.exec('BEGIN');
  try {
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [actor?.id ?? '']);
    await db.exec(actor ? 'SET LOCAL ROLE authenticated' : 'SET LOCAL ROLE anon');
    const result = await db.query(sql, params);
    return sql.startsWith('SELECT') ? result.rows.map(r => r.id) : result.affectedRows;
  } catch (error) {
    assert.equal(error.code, '42501', error.message);
    return 'denied';
  } finally { await db.exec('ROLLBACK'); }
}
try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE ROLE authenticator; CREATE ROLE dashboard_user; CREATE ROLE supabase_privileged_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO authenticated,anon;`);
  for (const file of (await readdir(migrations)).filter(f => /^2026102[26].*\.sql$/.test(f)).sort())
    await db.exec(await readFile(new URL(file, migrations), 'utf8'));
  await db.exec(proposal);
  for (const name of tables) {
    const { rows } = await db.query("SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename=$1", [name]);
    for (const p of rows) await db.exec(`DROP POLICY ${quote(p.policyname)} ON ${table(name)}`);
    await db.exec(`ALTER TABLE ${table(name)} ENABLE ROW LEVEL SECURITY`);
    for (const role of ['anon','authenticated','service_role']) {
      await db.exec(`REVOKE ALL ON ${table(name)} FROM ${role}`);
      const commands=['select','insert','update','delete'].filter(command=>grants[name][role][command]);
      if(commands.length) await db.exec(`GRANT ${commands.join(',')} ON ${table(name)} TO ${role}`);
    }
  }
  for (const p of policies) {
    const roles = p.roles.slice(1, -1).split(',').map(role => role === 'public' ? 'PUBLIC' : quote(role));
    await db.exec(`CREATE POLICY ${quote(p.policyname)} ON ${table(p.tablename)} AS ${p.permissive} FOR ${p.cmd} TO ${roles.join(',')}
      ${p.qual ? 'USING (' + p.qual + ')' : ''} ${p.with_check ? 'WITH CHECK (' + p.with_check + ')' : ''}`);
  }
  // Hosted public policies call security-definer helpers. Let anonymous test
  // sessions reach the false predicate even on fresh installs that revoke EXECUTE.
  await db.exec('GRANT SELECT ON public.products TO anon,authenticated; GRANT EXECUTE ON FUNCTION public.get_user_company_id(), public.user_has_permission(text) TO anon');
  const firms = [];
  for (const name of ['A','B']) {
    const f = { name, id: await fixture('companies', { name }), actors: [], rows: {} };
    firms.push(f);
    for (const [role, perms] of Object.entries({ admin:'all', hr:'hr', cashier:'pos_access', sales:'sales', inventory:'inventory', purchasing:'purchases', accountant:'finance', viewer:'' })) {
      const id = randomUUID(), email = id + '@qa.test';
      await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [id,email]);
      const roleId = await fixture('roles', { company_id: f.id, name: role, permissions: JSON.stringify(perms ? { [perms]: true } : {}) });
      await db.query('INSERT INTO public.users(id,company_id,role_id,email) VALUES($1,$2,$3,$4)', [id,f.id,roleId,email]);
      f.actors.push({ id, role, perms });
    }
    f.staff=f.actors[0].id;
    f.employee=await fixture('employees', { ...cases.employees(f), employee_number:'employee-reference' });
    f.supplier=await fixture('suppliers', { ...cases.suppliers(f), supplier_code:'supplier-reference' });
    f.customer=await fixture('customers', { ...cases.customers(f), customer_code:'customer-reference' });
    f.warehouse=await fixture('warehouses', { ...cases.warehouses(f), code:'warehouse-reference' });
    f.product=await fixture('products', { company_id:f.id, sku:'catalog-reference', product_name:'Catalog fixture', unit_price:100 });
    for (const key of Object.keys(cases)) {
      const seed=cases[key](f);
      const unique={ branches:'code', customers:'customer_code', departments:'code', employees:'employee_number', suppliers:'supplier_code', warehouses:'code', purchase_orders:'po_number', sales_orders:'order_number' }[key];
      if(unique) seed[unique]='target';
      if(key==='attendance')seed.attendance_date='2026-11-30';
      if(key==='inventory') {
        f.writeProduct=await fixture('products',{company_id:f.id,sku:'write-reference',product_name:'Write fixture',unit_price:1});
      }
      f.rows[key]=await fixture(key,seed);
    }
  }
  async function matrix() {
    const result = {};
    for (const name of tables) {
      const tbl=table(name), select=`SELECT id FROM ${tbl} ORDER BY id`;
      const update=`UPDATE ${tbl} SET id=id WHERE id=$1`, remove=`DELETE FROM ${tbl} WHERE id=$1`;
      const targetInsert=f=>cases[name](name==='inventory'?{...f, product:f.writeProduct}:f);
      result[name]={};
      for(const f of firms) {
        const other=firms.find(x=>x!==f);
        for(const actor of f.actors) {
          const ids=await asRole(actor,select);
          assert.ok(ids.includes(f.rows[name]) && !ids.includes(other.rows[name]),name+" / "+actor.role+" / "+f.name);
          const outcomes=[
            await asRole(actor,...insert(name,targetInsert(f))),
            await asRole(actor,...insert(name,targetInsert(other))),
            await asRole(actor,update,[f.rows[name]]),await asRole(actor,update,[other.rows[name]]),
            await asRole(actor,remove,[f.rows[name]]),await asRole(actor,remove,[other.rows[name]]),
          ];
          const allowed=actor.perms==='all'||actor.perms===permission[name];
          const expected=[allowed?1:'denied','denied',allowed?1:0,0,allowed?1:0,0]
            .map((value,i)=>grants[name].authenticated[['insert','update','delete'][Math.floor(i/2)]]?value:'denied');
          assert.deepEqual(outcomes,expected,name+' '+actor.role);
          if (name !== 'inventory') {
            const move=await asRole(actor,`UPDATE ${tbl} SET company_id=$2 WHERE id=$1`,[f.rows[name],other.id]);
            assert.equal(move,allowed?'denied':0,name+' / '+actor.role+' / foreign WITH CHECK');
            outcomes.push(move);
          }
          result[name][f.name+'-'+actor.role]={ids,outcomes};
        }
      }
      const f=firms[0];
      assert.deepEqual(await asRole(null,select),grants[name].anon.select?[]:'denied');
      assert.equal(await asRole(null,...insert(name,targetInsert(f))),'denied');
      assert.equal(await asRole(null,update,[f.rows[name]]),grants[name].anon.update?0:'denied');
      assert.equal(await asRole(null,remove,[f.rows[name]]),grants[name].anon.delete?0:'denied');
    }
    return result;
  }
  const warnings=async()=> lint && (await db.query(`SELECT name,cache_key,metadata->>'name' AS table_name FROM (${lint.join(' UNION ALL ')}) lint WHERE metadata->>'schema'='public' ORDER BY cache_key`)).rows;
  const targets=rows=>rows.filter(row=>row.name==='multiple_permissive_policies'&&tables.includes(row.table_name));
  const counts=rows=>Object.fromEntries(['multiple_permissive_policies','auth_rls_initplan'].map(rule=>[rule,rows.filter(row=>row.name===rule).length]));
  const metadata=async()=> (await db.query(`SELECT relname,relacl,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relname=ANY($1::text[]) ORDER BY relname`,[tables])).rows;
  async function plans() {
    const f = firms[0];
    const samples = {};
    const queries = {
      branch: ['SELECT id,name FROM public.branches WHERE id=$1', f.rows.branches],
      customers: ['SELECT * FROM public.customers WHERE company_id=$1 ORDER BY company_name', f.id],
      stock: ['SELECT * FROM public.inventory WHERE warehouse_id=$1', f.warehouse],
    };
    await db.exec('BEGIN');
    try {
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [f.actors[2].id]);
      await db.exec('SET LOCAL ROLE authenticated');
      for (const [name,[query,param]] of Object.entries(queries)) {
        const runs = [];
        for(let i=0;i<8;i++) {
          const result=await one('EXPLAIN (ANALYZE, FORMAT JSON) '+query,[param]);
          if(i)runs.push(result['QUERY PLAN'][0]);
        }
        samples[name]=runs.map(r=>r['Execution Time']).sort((a,b)=>a-b)[3];
      }
    } finally { await db.exec('ROLLBACK'); }
    return samples;
  }
  for(const f of firms)await db.query(`INSERT INTO public.customers(company_id,customer_code,company_name)
    SELECT $1,'bulk-'||g,'Synthetic customer '||g FROM generate_series(1,500) g`,[f.id]);
  await db.exec('ANALYZE public.customers');
  const before=await matrix(), acl=await metadata(), beforeWarnings=await warnings(), beforeMs=await plans();
  await db.exec(proposal);
  assert.deepEqual(await matrix(),before);
  assert.deepEqual(await metadata(),acl);
  const afterWarnings=await warnings(), afterMs=await plans();
  console.log(JSON.stringify({beforeMs,afterMs}));
  await db.exec(await readFile(new URL('../inspection/performance-advisor-company-write-rollback.sql', import.meta.url),'utf8'));
  assert.deepEqual(await matrix(),before);
  assert.deepEqual(await metadata(),acl);
  assert.deepEqual(await warnings(),beforeWarnings);
  console.log('PASS: rollback restored the access matrix and warning baseline');
  if(lint) {
    assert.equal(targets(beforeWarnings).length,55);
    assert.deepEqual(targets(afterWarnings),[]);
    assert.deepEqual(afterWarnings,beforeWarnings.filter(row=>!targets(beforeWarnings).includes(row)));
    console.log(JSON.stringify({before:counts(beforeWarnings),after:counts(afterWarnings),removed:targets(beforeWarnings).map(row=>row.cache_key)}));
  }
  console.log('PASS: 11 tables, 16 user sessions and anonymous access, matching rows and CRUD');
} finally {
  await db.close();
}
