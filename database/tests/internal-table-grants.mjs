import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { openLocalReceiptPostgres } from './assistant-receipt-postgres.mjs';

const db = await openLocalReceiptPostgres();
const dir = new URL('../../supabase/migrations/', import.meta.url);
const hardening = '20261129000100_revoke_internal_table_client_grants.sql';
const denyPolicies = '20261130000100_add_internal_table_client_deny_policies.sql';
const quota = '20261124000100_scope_cashier_ai_quota.sql';
const tables = ['kv_store_49449ec8', 'product_batches', 'product_serial_numbers', 'product_supplier_items', 'system_settings'];
const migrate = async file => db.exec(await readFile(new URL(file, dir), 'utf8'));
const as = (role, action, uid = '') => db.transaction(async tx => {
  await tx.exec('SET LOCAL ROLE ' + role);
  await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [uid]);
  return action(tx);
});
const consume = (uid, kind) => as('authenticated', tx =>
  tx.query('SELECT public.consume_integration_quota($1)', [kind]), uid);

try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;`);
  for (const file of (await readdir(dir)).filter(file => file.endsWith('.sql') && ![hardening, quota, denyPolicies].includes(file)).sort()) {
    await migrate(file);
  }

  await migrate(hardening);
  for (const table of tables) {
    await db.exec(`CREATE TABLE public.${table}(key text PRIMARY KEY, value jsonb NOT NULL);
      ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;
      GRANT ALL ON public.${table} TO anon, authenticated, service_role;`);
  }
  const quotaMetadata = () => db.query(`SELECT prosrc, proacl::text, relacl::text
    FROM pg_proc, pg_class WHERE pg_proc.oid='public.consume_integration_quota(text)'::regprocedure
      AND pg_class.oid='public.integration_usage'::regclass`);
  const before = (await quotaMetadata()).rows;
  await migrate(hardening);
  await migrate(hardening);
  assert.deepEqual((await quotaMetadata()).rows, before);
  for (const table of tables) {
    const { rows: [metadata] } = await db.query(`
      SELECT c.relrowsecurity, (SELECT count(*)::int FROM pg_policy WHERE polrelid=c.oid) AS policies,
        (SELECT count(*)::int FROM aclexplode(c.relacl)
          WHERE grantee IN ('anon'::regrole, 'authenticated'::regrole)) AS client_grants
      FROM pg_class c WHERE c.oid=$1::regclass`, ['public.' + table]);
    assert.deepEqual(metadata, { relrowsecurity: true, policies: 0, client_grants: 0 });
    for (const client of ['anon', 'authenticated']) {
      await assert.rejects(as(client, tx => tx.exec('SELECT * FROM public.' + table)), { code: '42501' });
      await assert.rejects(as(client, tx => tx.exec('TRUNCATE public.' + table)), { code: '42501' });
    }
  }
  await as('service_role', async tx => {
    await tx.exec(`INSERT INTO public.kv_store_49449ec8 VALUES ('qa','1')
      ON CONFLICT (key) DO UPDATE SET value=excluded.value;
      INSERT INTO public.kv_store_49449ec8 VALUES ('qa','2')
      ON CONFLICT (key) DO UPDATE SET value=excluded.value;`);
    assert.deepEqual((await tx.query("SELECT value FROM public.kv_store_49449ec8 WHERE key='qa'")).rows, [{ value: 2 }]);
    assert.equal((await tx.exec("DELETE FROM public.kv_store_49449ec8 WHERE key='qa' RETURNING key")).rowCount, 1);
  });
  console.log('PASS five tables: ACL, RLS, TRUNCATE denial, KV upsert/read/delete, quota unchanged');

  const internalTables = ['integration_usage', ...tables];
  const grants = () => db.query(`SELECT relname, relacl::text FROM pg_class
    WHERE relnamespace='public'::regnamespace AND relname=ANY($1::text[]) ORDER BY relname`, [internalTables]);
  const beforePolicyGrants = (await grants()).rows;
  await migrate(denyPolicies);
  await migrate(denyPolicies);
  assert.deepEqual((await grants()).rows, beforePolicyGrants);
  const { rows: coverage } = await db.query(`SELECT c.relname, c.relrowsecurity, p.permissive, p.cmd,
      p.roles::text, p.qual, p.with_check
    FROM pg_class c LEFT JOIN pg_policies p ON p.schemaname='public'
      AND p.tablename=c.relname AND p.policyname='erpx_internal_client_deny'
    WHERE c.relnamespace='public'::regnamespace AND c.relname=ANY($1::text[])`, [internalTables]);
  assert.equal(coverage.length, 6);
  for (const { relname, ...policy } of coverage) {
    assert.deepEqual(policy, { relrowsecurity: true, permissive: 'RESTRICTIVE', cmd: 'ALL',
      roles: '{anon,authenticated}', qual: 'false', with_check: 'false' }, relname);
    for (const client of ['anon', 'authenticated']) {
      await assert.rejects(as(client, tx => tx.exec('SELECT * FROM public.' + relname)), { code: '42501' });
    }
  }
  await as('service_role', async tx => {
    await tx.exec("INSERT INTO public.kv_store_49449ec8 VALUES ('qa','1') ON CONFLICT (key) DO UPDATE SET value=excluded.value");
    await tx.exec("INSERT INTO public.kv_store_49449ec8 VALUES ('qa','2') ON CONFLICT (key) DO UPDATE SET value=excluded.value");
    assert.deepEqual((await tx.exec("SELECT value FROM public.kv_store_49449ec8 WHERE key='qa'")).rows, [{ value: 2 }]);
    assert.equal((await tx.exec("DELETE FROM public.kv_store_49449ec8 WHERE key='qa'")).rowCount, 1);
  });
  await db.transaction(async tx => {
    await tx.exec(`INSERT INTO public.kv_store_49449ec8 VALUES ('rls','1');
      GRANT SELECT ON public.kv_store_49449ec8 TO anon, authenticated;
      CREATE POLICY qa_permissive ON public.kv_store_49449ec8 FOR SELECT TO anon, authenticated USING (true)`);
    for (const client of ['anon', 'authenticated']) {
      await tx.exec('SET LOCAL ROLE ' + client);
      assert.equal((await tx.exec('SELECT key FROM public.kv_store_49449ec8')).rowCount, 0);
      await tx.exec('RESET ROLE');
    }
    await tx.exec(`DROP POLICY qa_permissive ON public.kv_store_49449ec8;
      REVOKE SELECT ON public.kv_store_49449ec8 FROM anon, authenticated;
      DELETE FROM public.kv_store_49449ec8 WHERE key='rls'`);
  });
  console.log('PASS six explicit client deny policies, unchanged grants, KV service access and restrictive precedence');

  await migrate(quota);
  const company = randomUUID(), other = randomUUID(), inactive = randomUUID();
  for (const [id, status] of [[company, 'active'], [other, 'active'], [inactive, 'suspended']]) {
    await db.query("INSERT INTO public.companies(id,name,status) VALUES($1,'Synthetic',$2)", [id, status]);
  }
  const branch = randomUUID(), inactiveBranch = randomUUID();
  await db.query(`INSERT INTO public.branches(id,company_id,name,code,status)
    VALUES ($1,$3,'Active','ACTIVE','active'),($2,$3,'Inactive','INACTIVE','inactive')`, [branch, inactiveBranch, company]);
  async function actor(name, companyId, roleCompany, branchId = null) {
    const uid = randomUUID();
    const { rows: [role] } = await db.query(
      'INSERT INTO public.roles(company_id,name) VALUES($1,$2) ON CONFLICT (company_id,name) DO UPDATE SET name=excluded.name RETURNING id',
      [roleCompany, name]);
    const email = uid + '@qa.test';
    await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [uid, email]);
    await db.query('INSERT INTO public.users(id,company_id,branch_id,role_id,email) VALUES($1,$2,$3,$4,$5)',
      [uid, companyId, branchId, role.id, email]);
    return uid;
  }
  const cashier = await actor('cashier', company, company, branch);
  const denied = await actor('cashier', company, company, inactiveBranch);
  const inactiveAdmin = await actor('admin', inactive, inactive);
  const foreignRole = await actor('cashier', company, other, branch);
  const foreignAdmin = await actor('admin', company, other);
  await consume(cashier, 'ai');
  await assert.rejects(consume(cashier, 'zatca'), /Integration access denied/);
  await assert.rejects(consume(denied, 'ai'), /Integration access denied/);
  for (const name of ['owner', 'super_admin', 'admin', 'manager', 'accountant', 'developer']) {
    const uid = await actor(name, company, company);
    await consume(uid, 'ai');
    await consume(uid, 'zatca');
  }
  for (const uid of [inactiveAdmin, foreignRole, foreignAdmin]) {
    for (const kind of ['ai', 'zatca']) await assert.rejects(consume(uid, kind), /Integration access denied/);
  }
  assert.deepEqual((await db.query('SELECT kind, count(*)::int AS total FROM integration_usage GROUP BY kind ORDER BY kind')).rows,
    [{ kind: 'ai', total: 7 }, { kind: 'zatca', total: 6 }]);
  console.log('PASS quota: active cashier AI only, inactive/foreign access denied, six authorized roles AI and ZATCA');

  // The canonical fixture above has no roles.status column.
  await db.exec("ALTER TABLE public.roles ADD COLUMN status text DEFAULT 'active'");
  const nullableRole = await actor('manager', other, other);
  await db.query("UPDATE public.roles SET status=NULL WHERE company_id=$1 AND name='manager'", [other]);
  await consume(nullableRole, 'ai');
  await consume(nullableRole, 'zatca');
  for (const [name, status] of [['owner', 'inactive'], ['accountant', '']]) {
    const uid = await actor(name, other, other);
    await db.query('UPDATE public.roles SET status=$1 WHERE company_id=$2 AND name=$3', [status, other, name]);
    for (const kind of ['ai', 'zatca']) {
      await assert.rejects(consume(uid, kind), /Integration access denied/);
    }
    assert.equal((await db.query('SELECT 1 FROM public.integration_usage WHERE user_id=$1', [uid])).rowCount, 0);
  }
  console.log('PASS role status: absent column and NULL preserve compatibility; inactive and empty string deny both services without usage');

  const rateUser = await actor('developer', other, other);
  for (const [kind, limit] of [['ai', 10], ['zatca', 20]]) {
    for (let i = 0; i < limit; i++) await consume(rateUser, kind);
    await assert.rejects(consume(rateUser, kind), /Integration rate limit reached/);
    const { rows: [usage] } = await db.query(
      'SELECT count(*)::int AS total FROM public.integration_usage WHERE user_id=$1 AND kind=$2', [rateUser, kind]);
    assert.equal(usage.total, limit);
  }
  for (const client of ['anon', 'authenticated']) {
    for (const statement of ['SELECT * FROM public.integration_usage', 'TRUNCATE public.integration_usage',
      "INSERT INTO public.integration_usage(user_id,company_id,kind) VALUES(NULL,NULL,'ai')"]) {
      await assert.rejects(as(client, tx => tx.exec(statement), rateUser), { code: '42501' });
    }
  }
  console.log('PASS quota caps: 10 AI and 20 ZATCA; direct SELECT, INSERT and TRUNCATE denied for both client roles');
} finally {
  await db.close();
}
