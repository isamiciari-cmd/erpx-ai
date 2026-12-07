import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { createCanonicalDatabase } from '../inspection/canonical-catalog.mjs';
import { openLocalReceiptPostgres } from './assistant-receipt-postgres.mjs';

const native = process.argv.includes('--native');
let db;
let checks = 0;
const one = async (connection, sql, params = []) => (await connection.query(sql, params)).rows[0];
const check = async (name, run) => {
  await run();
  checks++;
  console.log('PASS ' + name);
};
try {
  db = native ? await openLocalReceiptPostgres() : (await createCanonicalDatabase()).db;
  if (native) {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
   CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz);
   CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   GRANT USAGE ON SCHEMA auth TO anon,authenticated,service_role;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon,authenticated,service_role;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon,authenticated,service_role;`);
    const directory = new URL('../../supabase/migrations/', import.meta.url);
    for (const name of (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort())
      await db.exec(await readFile(new URL(name, directory), 'utf8'));
  }
  const as = (actor, run) =>
    db.transaction(async (tx) => {
      await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [actor || '']);
      await tx.exec(actor ? 'SET LOCAL ROLE authenticated' : 'SET LOCAL ROLE anon');
      return run(tx);
    });
  const rpc = (actor, name, params = []) => {
    assert.match(name, /^[a-z_]+$/);
    return as(
      actor,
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
  };
  const fixture = async (label) => {
    const [company, writer, reviewer, branch, branchUser, warehouse, product, customer, supplier] =
      Array.from({ length: 9 }, randomUUID);
    await db.query("INSERT INTO public.companies(id,name,currency) VALUES($1,$2,'SAR')", [
      company,
      label,
    ]);
    await db.query(
      "INSERT INTO public.branches(id,company_id,name,code) VALUES($1,$2,'Other branch','OTHER')",
      [branch, company],
    );
    for (const [id, name, location] of [
      [writer, 'accountant', null],
      [reviewer, 'admin', null],
      [branchUser, 'finance_manager', branch],
    ]) {
      const role = randomUUID();
      await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [
        id,
        id + '@synthetic.test',
      ]);
      await db.query(
        'INSERT INTO public.roles(id,company_id,name,permissions) VALUES($1,$2,$3,\'{"all":true}\')',
        [role, company, name],
      );
      await db.query(
        'INSERT INTO public.users(id,company_id,role_id,branch_id,email) VALUES($1,$2,$3,$4,$5)',
        [id, company, role, location, id + '@synthetic.test'],
      );
    }
    await db.query(
      "INSERT INTO public.warehouses(id,company_id,name,code) VALUES($1,$2,'Opening company-wide stock','OPEN')",
      [warehouse, company],
    );
    await db.query(
      "INSERT INTO public.products(id,company_id,sku,product_name,cost_price,unit_price,vat_rate) VALUES($1,$2,'OPEN','Opening stock',200,250,15)",
      [product, company],
    );
    await db.query(
      "INSERT INTO public.customers(id,company_id,customer_code,company_name) VALUES($1,$2,'OPEN','Opening customer')",
      [customer, company],
    );
    await db.query(
      "INSERT INTO public.suppliers(id,company_id,supplier_code,company_name) VALUES($1,$2,'OPEN','Opening supplier')",
      [supplier, company],
    );
    const accounts = {};
    for (const [key, type] of [
      ['bank', 'asset'],
      ['receivables', 'asset'],
      ['payables', 'liability'],
      ['inventory', 'asset'],
      ['input_vat', 'asset'],
      ['output_vat', 'liability'],
      ['revenue', 'revenue'],
      ['bank_fees', 'expense'],
      ['capital', 'equity'],
      ['retained_earnings', 'equity'],
    ]) {
      accounts[key] = await rpc(reviewer, 'save_financial_account', [
        company,
        null,
        'OPEN-' + key,
        key,
        type,
        true,
        key,
        null,
        true,
      ]);
      if (key !== 'bank')
        await rpc(reviewer, 'configure_financial_mapping', [
          company,
          key,
          accounts[key].id,
          'Synthetic schedule test configuration',
        ]);
    }
    const bank = await rpc(reviewer, 'save_bank_account', [
      company,
      null,
      null,
      'Opening company bank',
      accounts.bank.id,
      'SAR',
    ]);
    return {
      company,
      writer,
      reviewer,
      branchUser,
      warehouse,
      product,
      customer,
      supplier,
      accounts,
      bank,
    };
  };
  const f = await fixture('OPENING SCHEDULES SYNTHETIC');
  const { today } = await one(db, 'SELECT current_date::text today');
  const lines = [
    { account_id: f.accounts.bank.id, debit: 5000, credit: 0 },
    { account_id: f.accounts.receivables.id, debit: 500, credit: 0 },
    { account_id: f.accounts.inventory.id, debit: 600, credit: 0 },
    { account_id: f.accounts.payables.id, debit: 0, credit: 400 },
    { account_id: f.accounts.capital.id, debit: 0, credit: 5700 },
  ];
  const schedules = [
    {
      kind: 'customer',
      entity_id: f.customer,
      amount: 500,
      due_date: today,
      reference: 'CUSTOMER-OPEN',
    },
    {
      kind: 'supplier',
      entity_id: f.supplier,
      amount: 400,
      due_date: today,
      reference: 'SUPPLIER-OPEN',
    },
    {
      kind: 'inventory',
      entity_id: f.product,
      warehouse_id: f.warehouse,
      quantity: 3,
      unit_cost: 200,
      amount: 600,
      reference: 'STOCK-OPEN',
    },
  ];
  await check(
    'GL-only opening refuses unsupported AR/AP/stock control balances without detailed schedules',
    async () => {
      await assert.rejects(
        rpc(f.writer, 'prepare_opening_journal', [f.company, today, randomUUID(), lines]),
        { code: '23514' },
      );
      await assert.rejects(
        rpc(f.writer, 'prepare_financial_opening', [
          f.company,
          today,
          randomUUID(),
          lines,
          schedules.slice(0, 2),
        ]),
        { code: '23514' },
      );
      assert.equal(
        (
          await one(db, 'SELECT count(*)::int n FROM public.business_records WHERE company_id=$1', [
            f.company,
          ])
        ).n,
        0,
      );
    },
  );
  const request = randomUUID();
  let opening = await rpc(f.writer, 'prepare_financial_opening', [
    f.company,
    today,
    request,
    lines,
    schedules,
  ]);
  await check(
    'immutable detailed opening schedules are scoped and idempotent without creating tax documents',
    async () => {
      assert.equal(
        (
          await rpc(f.writer, 'prepare_financial_opening', [
            f.company,
            today,
            request,
            lines,
            schedules,
          ])
        ).id,
        opening.id,
      );
      await assert.rejects(
        rpc(f.writer, 'prepare_financial_opening', [f.company, today, request, lines, []]),
        { code: '22023' },
      );
      assert.equal(
        (
          await one(
            db,
            'SELECT count(*)::int n FROM public.financial_opening_items WHERE company_id=$1',
            [f.company],
          )
        ).n,
        3,
      );
      await assert.rejects(
        as(f.writer, (tx) =>
          tx.query('UPDATE public.financial_opening_items SET amount=1 WHERE company_id=$1', [
            f.company,
          ]),
        ),
        { code: '42501' },
      );
      assert.equal(
        (
          await as(f.branchUser, (tx) =>
            one(
              tx,
              'SELECT count(*)::int n FROM public.financial_opening_items WHERE company_id=$1',
              [f.company],
            ),
          )
        ).n,
        0,
      );
    },
  );
  await assert.rejects(
    rpc(f.writer, 'approve_opening_journal', [
      f.company,
      opening.id,
      opening.version,
      'Self approval',
    ]),
    { code: '42501' },
  );
  opening = await rpc(f.reviewer, 'approve_opening_journal', [
    f.company,
    opening.id,
    opening.version,
    'Independent schedule and GL review',
  ]);
  const postingRequest = randomUUID(),
    version = opening.version;
  opening = await rpc(f.writer, 'post_opening_journal', [
    f.company,
    opening.id,
    version,
    postingRequest,
  ]);
  await check(
    'reviewed opening posts native inventory and balanced GL atomically exactly once',
    async () => {
      assert.equal(
        (
          await rpc(f.writer, 'post_opening_journal', [
            f.company,
            opening.id,
            version,
            postingRequest,
          ])
        ).id,
        opening.id,
      );
      assert.equal(
        (
          await one(
            db,
            'SELECT quantity_available::int quantity FROM public.inventory WHERE product_id=$1',
            [f.product],
          )
        ).quantity,
        3,
      );
      assert.equal(
        (
          await one(
            db,
            "SELECT count(*)::int n FROM public.inventory_movements WHERE company_id=$1 AND reference_type='financial_opening'",
            [f.company],
          )
        ).n,
        1,
      );
      assert.equal(
        (
          await one(db, 'SELECT count(*)::int n FROM public.journal_entries WHERE company_id=$1', [
            f.company,
          ])
        ).n,
        1,
      );
      assert.equal(
        (
          await one(db, 'SELECT count(*)::int n FROM public.invoices WHERE company_id=$1', [
            f.company,
          ])
        ).n,
        0,
      );
      assert.equal(
        (
          await one(db, 'SELECT count(*)::int n FROM public.supplier_bills WHERE company_id=$1', [
            f.company,
          ])
        ).n,
        0,
      );
      await assert.rejects(
        db.query('UPDATE public.products SET cost_price=1 WHERE id=$1', [f.product]),
        { code: '55000' },
      );
    },
  );
  let workspace = await rpc(f.writer, 'financial_workspace', [f.company]);
  const customerItem = workspace.opening_items.find((item) => item.kind === 'customer'),
    supplierItem = workspace.opening_items.find((item) => item.kind === 'supplier');
  await check(
    'opening customer/supplier aging and inventory independently reconcile immediately after posting',
    async () => {
      const controls = await rpc(f.writer, 'read_financial_reconciliation', [f.company, today]);
      for (const key of ['AR', 'AP', 'inventory']) {
        assert.equal(controls[key].ready, true);
        assert.equal(controls[key].difference, 0);
      }
      assert.equal(controls.AR.subledger, 500);
      assert.equal(controls.AP.subledger, 400);
      assert.equal(controls.inventory.subledger, 600);
      assert.equal(controls.bank.ready, false);
      const aging = await as(f.writer, (tx) =>
        tx.query(
          'SELECT kind,outstanding::text FROM public.opening_balance_aging($1,$2,NULL,NULL) ORDER BY kind',
          [f.company, today],
        ),
      );
      assert.deepEqual(aging.rows, [
        { kind: 'customer', outstanding: '500.00' },
        { kind: 'supplier', outstanding: '400.00' },
      ]);
    },
  );
  const receiptRequest = randomUUID();
  const receipt = await rpc(f.writer, 'settle_financial_opening', [
    f.company,
    customerItem.id,
    f.bank.id,
    200,
    today,
    'OPEN-CUSTOMER-RECEIPT',
    receiptRequest,
  ]);
  await assert.rejects(
    rpc(f.reviewer, 'settle_financial_opening', [
      f.company,
      supplierItem.id,
      f.bank.id,
      150,
      today,
      'Self supplier payment',
      randomUUID(),
    ]),
    { code: '42501' },
  );
  await rpc(f.writer, 'settle_financial_opening', [
    f.company,
    supplierItem.id,
    f.bank.id,
    150,
    today,
    'OPEN-SUPPLIER-PAYMENT',
    randomUUID(),
  ]);
  await check(
    'opening partial settlements conserve controls, prevent overpayment and preserve approval/payment separation',
    async () => {
      assert.equal(
        (
          await rpc(f.writer, 'settle_financial_opening', [
            f.company,
            customerItem.id,
            f.bank.id,
            200,
            today,
            'OPEN-CUSTOMER-RECEIPT',
            receiptRequest,
          ])
        ).id,
        receipt.id,
      );
      await assert.rejects(
        rpc(f.writer, 'settle_financial_opening', [
          f.company,
          customerItem.id,
          f.bank.id,
          301,
          today,
          'OVERPAY',
          randomUUID(),
        ]),
        { code: '22023' },
      );
      assert.equal(
        (await rpc(f.writer, 'customer_statement', [f.company, f.customer, today])).balance,
        300,
      );
      assert.equal(
        (await rpc(f.writer, 'supplier_statement', [f.company, f.supplier, today])).balance,
        250,
      );
      const controls = await rpc(f.writer, 'read_financial_reconciliation', [f.company, today]);
      for (const key of ['AR', 'AP', 'inventory']) assert.equal(controls[key].difference, 0);
      assert.deepEqual(await rpc(f.writer, 'preview_receivable_control', [f.company, today]), {
        ledger: 300,
        subledger: 300,
        difference: 0,
      });
    },
  );
  await check(
    native
      ? 'concurrent opening allocations cannot exceed the same item balance'
      : 'opening allocation rejects excess after a committed settlement',
    async () => {
      const settle = () =>
        rpc(f.writer, 'settle_financial_opening', [
          f.company,
          customerItem.id,
          f.bank.id,
          200,
          today,
          'SECOND-RECEIPT',
          randomUUID(),
        ]);
      if (native) {
        const results = await Promise.allSettled([settle(), settle()]);
        assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
        assert.equal(results.find((result) => result.status === 'rejected').reason.code, '22023');
      } else {
        await settle();
        await assert.rejects(settle(), { code: '22023' });
      }
      assert.equal(
        (await rpc(f.writer, 'customer_statement', [f.company, f.customer, today])).balance,
        100,
      );
    },
  );
  workspace = await rpc(f.writer, 'financial_workspace', [f.company]);
  const nativeLines = workspace.bank_journal_lines;
  const bankClosing = nativeLines.reduce((sum, line) => sum + Number(line.amount), 0);
  const rows = nativeLines.map((line) => ({
    external_id: line.id,
    booked_on: today,
    description: 'Synthetic opening/source settlement',
    amount: line.amount,
  }));
  const statement = await rpc(f.writer, 'import_bank_statement', [
    f.company,
    f.bank.id,
    today,
    today,
    0,
    bankClosing,
    rows,
    randomUUID(),
  ]);
  workspace = await rpc(f.writer, 'financial_workspace', [f.company]);
  for (const line of workspace.statement_lines) {
    await rpc(f.writer, 'match_bank_statement_line', [
      f.company,
      line.id,
      [{ journal_line_id: line.external_id, amount: line.amount }],
      randomUUID(),
    ]);
  }
  await rpc(f.reviewer, 'approve_bank_reconciliation', [
    f.company,
    statement.id,
    'Independent synthetic opening and bank proof',
  ]);
  await check(
    'opening-ledger and detailed source settlements reconcile AR/AP/inventory/bank at the same cutoff',
    async () => {
      const controls = await rpc(f.writer, 'read_financial_reconciliation', [f.company, today]);
      for (const key of ['AR', 'AP', 'inventory', 'bank']) {
        assert.equal(controls[key].ready, true);
        assert.equal(controls[key].difference, 0);
      }
      assert.equal(controls.bank.ledger, 5250);
      assert.equal(controls.AR.ledger, 100);
      assert.equal(controls.AP.ledger, 250);
    },
  );
  const g = await fixture('FEE AND VAT SAFETY SYNTHETIC');
  const imported = await rpc(g.writer, 'import_bank_statement', [
    g.company,
    g.bank.id,
    today,
    today,
    0,
    -25,
    [{ external_id: 'ONE-FEE', booked_on: today, description: 'Synthetic fee', amount: -25 }],
    randomUUID(),
  ]);
  const state = await rpc(g.writer, 'financial_workspace', [g.company]);
  const feeLine = state.statement_lines.find((line) => line.statement_id === imported.id);
  const fee = await rpc(g.writer, 'post_bank_fee', [g.company, feeLine.id, randomUUID()]);
  await rpc(g.writer, 'unmatch_bank_statement_line', [
    g.company,
    feeLine.id,
    'Synthetic review of source uniqueness',
  ]);
  await check(
    'a bank fee cannot be posted twice for one source after unmatching and using a different request ID',
    async () => {
      await assert.rejects(rpc(g.writer, 'post_bank_fee', [g.company, feeLine.id, randomUUID()]), {
        code: '23505',
      });
      assert.equal(
        (
          await one(db, 'SELECT count(*)::int n FROM public.journal_entries WHERE company_id=$1', [
            g.company,
          ])
        ).n,
        1,
      );
      assert.equal(
        (
          await one(
            db,
            "SELECT count(*)::int n FROM public.financial_command_requests WHERE company_id=$1 AND kind='bank_fee'",
            [g.company],
          )
        ).n,
        1,
      );
      const line = await one(
        db,
        'SELECT id FROM public.journal_entry_lines WHERE journal_entry_id=$1 AND account_id=$2',
        [fee.journal_id, g.accounts.bank.id],
      );
      await rpc(g.writer, 'match_bank_statement_line', [
        g.company,
        feeLine.id,
        [{ journal_line_id: line.id, amount: -25 }],
        randomUUID(),
      ]);
    },
  );
  await rpc(g.reviewer, 'configure_financial_policy', [
    g.company,
    {
      currency_code: 'SAR',
      inventory_system: 'perpetual',
      recoverable_input_vat: false,
      aging_buckets: [30, 60, 90],
    },
    'Synthetic unsupported capitalization negative case',
  ]);
  let bill = await rpc(g.writer, 'save_supplier_bill', [
    g.company,
    null,
    null,
    {
      branch_id: null,
      supplier_id: g.supplier,
      invoice_number: 'NONRECOVERABLE',
      invoice_date: today,
      due_date: today,
      lines: [
        {
          product_id: g.product,
          warehouse_id: g.warehouse,
          quantity: 1,
          unit_cost: 200,
          vat_rate: 15,
        },
      ],
    },
  ]);
  bill = await rpc(g.writer, 'transition_supplier_bill', [
    g.company,
    bill.id,
    bill.version,
    'submitted',
    randomUUID(),
  ]);
  bill = await rpc(g.reviewer, 'transition_supplier_bill', [
    g.company,
    bill.id,
    bill.version,
    'approved',
    randomUUID(),
  ]);
  await check(
    'unsupported nonrecoverable VAT supplier posting fails closed and rolls back stock, journal and request',
    async () => {
      const failedRequest = randomUUID();
      await assert.rejects(
        rpc(g.writer, 'transition_supplier_bill', [
          g.company,
          bill.id,
          bill.version,
          'posted',
          failedRequest,
        ]),
        { code: '22023' },
      );
      assert.equal(
        (await one(db, 'SELECT status FROM public.supplier_bills WHERE id=$1', [bill.id])).status,
        'approved',
      );
      assert.equal(
        (
          await one(db, 'SELECT count(*)::int n FROM public.journal_entries WHERE company_id=$1', [
            g.company,
          ])
        ).n,
        1,
      );
      assert.equal(
        (
          await one(
            db,
            'SELECT coalesce(sum(quantity_available),0)::int quantity FROM public.inventory WHERE product_id=$1',
            [g.product],
          )
        ).quantity,
        0,
      );
      assert.equal(
        (
          await one(
            db,
            'SELECT count(*)::int n FROM public.inventory_movements WHERE company_id=$1',
            [g.company],
          )
        ).n,
        0,
      );
      assert.equal(
        (
          await one(
            db,
            'SELECT count(*)::int n FROM public.financial_command_requests WHERE company_id=$1 AND request_id=$2',
            [g.company, failedRequest],
          )
        ).n,
        0,
      );
    },
  );
  console.log(
    JSON.stringify({
      environment: native ? 'isolated native PostgreSQL' : 'PGlite',
      checks,
      openingSubledgers: true,
      feeSourceUnique: true,
      unsupportedVatFailsClosed: true,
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
  if (db) await db.close();
}
