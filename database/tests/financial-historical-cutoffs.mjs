import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';

// Build the real pre-guard migration baseline, reproduce the source drift, then upgrade it.
// No trigger is disabled and no final journal is inserted by this test.
const entry = import.meta.resolve('@electric-sql/pglite');
const { PGlite } = await import(entry);
const { uuid_ossp } = await import(new URL('./contrib/uuid_ossp.js', entry));
const { pgcrypto } = await import(new URL('./contrib/pgcrypto.js', entry));
const db = new PGlite({ extensions: { 'uuid-ossp': uuid_ossp, pgcrypto } });
const guard = '20261205010006_historical_receivable_evidence.sql';
let checks = 0;
const one = async (connection, sql, params = []) => (await connection.query(sql, params)).rows[0];
const check = async (name, run) => {
  await run();
  checks++;
  console.log('PASS ' + name);
};
try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
   CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz);
   CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   GRANT USAGE ON SCHEMA auth TO anon,authenticated,service_role;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon,authenticated,service_role;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon,authenticated,service_role;`);
  const directory = new URL('../../supabase/migrations/', import.meta.url);
  for (const name of (await readdir(directory))
    .filter((name) => name.endsWith('.sql') && name !== guard)
    .sort())
    await db.exec(await readFile(new URL(name, directory), 'utf8'));
  const [company, user, role, product, customerA, customerB, customerC] = Array.from(
    { length: 7 },
    randomUUID,
  );
  await db.query(
    "INSERT INTO public.companies(id,name,currency) VALUES($1,'HISTORICAL EVIDENCE SYNTHETIC','SAR')",
    [company],
  );
  await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [
    user,
    user + '@synthetic.test',
  ]);
  await db.query(
    "INSERT INTO public.roles(id,company_id,name,permissions) VALUES($1,$2,'admin','{\"all\":true}')",
    [role, company],
  );
  await db.query('INSERT INTO public.users(id,company_id,role_id,email) VALUES($1,$2,$3,$4)', [
    user,
    company,
    role,
    user + '@synthetic.test',
  ]);
  await db.query(
    "INSERT INTO public.products(id,company_id,sku,product_name,unit_price,cost_price,vat_rate,product_type,track_inventory) VALUES($1,$2,'SERVICE','Historical service',100,0,15,'SERVICE',false)",
    [product, company],
  );
  for (const [index, customer] of [customerA, customerB, customerC].entries())
    await db.query(
      "INSERT INTO public.customers(id,company_id,customer_code,company_name) VALUES($1,$2,$3,'Synthetic customer')",
      [customer, company, 'HIST-' + index],
    );
  const { today, yesterday } = await one(
    db,
    'SELECT current_date::text today,(current_date-1)::text yesterday',
  );
  const as = (run) =>
    db.transaction(async (tx) => {
      await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [user]);
      await tx.exec('SET LOCAL ROLE authenticated');
      return run(tx);
    });
  const rpc = (name, params) =>
    as(
      async (tx) =>
        (
          await one(
            tx,
            `SELECT public.${name}(${params.map((_, index) => '$' + (index + 1)).join(',')}) value`,
            params.map((value) =>
              value !== null && typeof value === 'object' ? JSON.stringify(value) : value,
            ),
          )
        ).value,
    );
  const aging = (customer) =>
    as((tx) =>
      tx.query('SELECT outstanding::text FROM public.receivable_aging($1,$2,$3)', [
        company,
        yesterday,
        customer,
      ]),
    );
  const issue = async (customer) => {
    const draft = await rpc('save_invoice_draft', [
      company,
      customer,
      [{ product_id: product, quantity: 1 }],
      today,
      null,
      randomUUID(),
    ]);
    await as((tx) =>
      tx.query('UPDATE public.invoices SET issue_date=$2 WHERE id=$1', [
        draft.invoice_id,
        yesterday,
      ]),
    );
    return rpc('issue_invoice', [draft.invoice_id]);
  };
  const invoiceA = await issue(customerA),
    request = randomUUID();
  await rpc('record_invoice_payment', [invoiceA.id, 40, 'cash', null, request]);
  await check(
    'existing direct-client receipt mutation restrictions already preserve the native payment command',
    async () => {
      const updated = await as((tx) =>
        tx.query(
          "UPDATE public.payments SET status='refunded' WHERE company_id=$1 AND payment_number=$2 RETURNING status",
          [company, 'RCPT-' + request],
        ),
      );
      assert.equal(updated.rows.length, 0);
      assert.deepEqual(await rpc('preview_receivable_control', [company, today]), {
        ledger: 75,
        subledger: 75,
        difference: 0,
      });
    },
  );
  const invoiceB = await issue(customerB);
  // Simulate inherited privileged/imported history using synthetic rows only. Existing client RLS
  // already denies this mutation; no production exploit or new mutation control is claimed.
  await db.query("UPDATE public.invoices SET status='cancelled',updated_at=now() WHERE id=$1", [
    invoiceB.id,
  ]);
  await check(
    'pre-upgrade later cancellation demonstrates a misleading earlier-cutoff empty result',
    async () => {
      assert.deepEqual((await aging(customerB)).rows, []);
    },
  );
  await db.exec(await readFile(new URL(guard, directory), 'utf8'));
  await check(
    'only the historical request with missing later-correction evidence fails closed',
    async () => {
      await assert.rejects(
        aging(customerB),
        (error) =>
          error.code === '55000' && /Historical receivable balance unavailable/.test(error.message),
      );
      assert.deepEqual((await aging(customerA)).rows, [{ outstanding: '115.00' }]);
      const current = await as((tx) =>
        tx.query('SELECT outstanding::text FROM public.receivable_aging($1,$2,$3)', [
          company,
          today,
          customerA,
        ]),
      );
      assert.deepEqual(current.rows, [{ outstanding: '75.00' }]);
      await assert.rejects(rpc('customer_statement', [company, customerB, yesterday]), {
        code: '55000',
      });
    },
  );
  const invoiceC = await issue(customerC);
  await check(
    'existing recognized-invoice and line restrictions remain in effect without adding new write controls',
    async () => {
      for (const [sql, params] of [
        [
          "UPDATE public.invoices SET status='cancelled',updated_at=now() WHERE id=$1 RETURNING id",
          [invoiceC.id],
        ],
        ['UPDATE public.invoices SET total_amount=1 WHERE id=$1 RETURNING id', [invoiceC.id]],
        [
          'UPDATE public.invoice_lines SET unit_price=1 WHERE invoice_id=$1 RETURNING id',
          [invoiceC.id],
        ],
      ])
        assert.equal((await as((tx) => tx.query(sql, params))).rows.length, 0);
    },
  );
  await check(
    'clients cannot manufacture or rewrite a completed receipt; native receipt RPC remains functional',
    async () => {
      assert.equal(
        (
          await as((tx) =>
            tx.query(
              "UPDATE public.payments SET status='refunded' WHERE company_id=$1 AND payment_number=$2 RETURNING id",
              [company, 'RCPT-' + request],
            ),
          )
        ).rows.length,
        0,
      );
      await rpc('record_invoice_payment', [invoiceC.id, 40, 'cash', null, randomUUID()]);
      assert.deepEqual(
        await one(db, 'SELECT amount_due::text due FROM public.invoices WHERE id=$1', [
          invoiceC.id,
        ]),
        { due: '75.00' },
      );
      assert.deepEqual((await aging(customerC)).rows, [{ outstanding: '115.00' }]);
    },
  );
  console.log(
    JSON.stringify({
      checks,
      existingClientMutationControlsRetained: true,
      legacyCancellationFixtureIsPrivilegedSynthetic: true,
      historicalGuardIsSelective: true,
      nativeReceiptPreserved: true,
      syntheticSQLIdentities: true,
      realSupabaseAuthAcceptance: false,
      hostedChanged: false,
    }),
  );
} catch (error) {
  console.error(
    'FAIL',
    error.message,
    error.code || '',
    error.where || '',
    error instanceof assert.AssertionError ? error.stack : '',
  );
  process.exitCode = 1;
} finally {
  await db.close();
}
