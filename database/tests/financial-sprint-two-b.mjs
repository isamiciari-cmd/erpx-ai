import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { createCanonicalDatabase } from '../inspection/canonical-catalog.mjs';
import { openLocalReceiptPostgres } from './assistant-receipt-postgres.mjs';

// --native always creates a new loopback embedded cluster; no connection URL is accepted.
const native = process.argv.includes('--native');
let db;
let checks = 0;
const one = async (connection, sql, args = []) => (await connection.query(sql, args)).rows[0];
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
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      GRANT USAGE ON SCHEMA auth TO anon,authenticated,service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon,authenticated,service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon,authenticated,service_role;`);
    const directory = new URL('../../supabase/migrations/', import.meta.url);
    for (const name of (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort()) {
      await db.exec(await readFile(new URL(name, directory), 'utf8'));
    }
  }
  const as = (actor, run) =>
    db.transaction(async (tx) => {
      await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [actor || '']);
      await tx.exec(actor ? 'SET LOCAL ROLE authenticated' : 'SET LOCAL ROLE anon');
      return run(tx);
    });
  const rpc = (actor, name, params = []) => {
    assert.match(name, /^[a-z_]+$/);
    const values = params.map((value) =>
      value !== null && typeof value === 'object' ? JSON.stringify(value) : value,
    );
    return as(
      actor,
      async (tx) =>
        (
          await one(
            tx,
            `SELECT public.${name}(${params.map((_, i) => '$' + (i + 1)).join(',')}) AS value`,
            values,
          )
        ).value,
    );
  };
  const [
    company,
    foreign,
    branch,
    accountant,
    admin,
    reviewer,
    cashier,
    outsider,
    branchUser,
    warehouse,
    product,
    service,
    customer,
    supplier,
  ] = Array.from({ length: 14 }, randomUUID);
  await db.query(
    "INSERT INTO public.companies(id,name,currency) VALUES($1,'SPRINT TWO B SYNTHETIC','SAR'),($2,'FOREIGN SYNTHETIC','SAR')",
    [company, foreign],
  );
  await db.query(
    "INSERT INTO public.branches(id,company_id,name,code) VALUES($1,$2,'Separate branch','OTHER')",
    [branch, company],
  );
  for (const [id, tenant, location, name, permissions] of [
    [accountant, company, null, 'accountant', { finance: true, inventory: true }],
    [admin, company, null, 'admin', { all: true }],
    [reviewer, company, null, 'manager', { all: true }],
    [cashier, company, null, 'cashier', { pos_access: true }],
    [outsider, foreign, null, 'admin', { all: true }],
    [branchUser, company, branch, 'finance_manager', { finance: true }],
  ]) {
    const role = randomUUID();
    await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [id, id + '@synthetic.test']);
    await db.query('INSERT INTO public.roles(id,company_id,name,permissions) VALUES($1,$2,$3,$4)', [
      role,
      tenant,
      name,
      permissions,
    ]);
    await db.query(
      'INSERT INTO public.users(id,company_id,branch_id,role_id,email) VALUES($1,$2,$3,$4,$5)',
      [id, tenant, location, role, id + '@synthetic.test'],
    );
  }
  await db.query(
    "INSERT INTO public.warehouses(id,company_id,name,code) VALUES($1,$2,'Synthetic company treasury stock','LOCAL')",
    [warehouse, company],
  );
  await db.query(
    "INSERT INTO public.products(id,company_id,sku,product_name,unit_price,cost_price,vat_rate) VALUES($1,$2,'ITEM','Synthetic stock',300,200,15)",
    [product, company],
  );
  await db.query(
    "INSERT INTO public.products(id,company_id,sku,product_name,unit_price,cost_price,vat_rate,product_type,track_inventory) VALUES($1,$2,'SERVICE','Synthetic service',100,0,15,'SERVICE',false)",
    [service, company],
  );
  await db.query(
    "INSERT INTO public.customers(id,company_id,customer_code,company_name) VALUES($1,$2,'CUSTOMER','Synthetic customer')",
    [customer, company],
  );
  await db.query(
    "INSERT INTO public.suppliers(id,company_id,supplier_code,company_name) VALUES($1,$2,'SUPPLIER','Synthetic supplier')",
    [supplier, company],
  );
  const { today, fiscal_start: fiscalStart } = await one(
    db,
    "SELECT current_date::text today,(current_date-interval '1 year'+interval '1 day')::date::text fiscal_start",
  );
  const accounts = {};
  for (const [key, code, type] of [
    ['bank', 'TEST-BANK', 'asset'],
    ['receivables', 'TEST-AR', 'asset'],
    ['payables', 'TEST-AP', 'liability'],
    ['inventory', 'TEST-INVENTORY', 'asset'],
    ['input_vat', 'TEST-INPUT-VAT', 'asset'],
    ['output_vat', 'TEST-OUTPUT-VAT', 'liability'],
    ['revenue', 'TEST-REVENUE', 'revenue'],
    ['bank_fees', 'TEST-FEES', 'expense'],
    ['capital', 'TEST-CAPITAL', 'equity'],
    ['retained_earnings', 'TEST-RETAINED', 'equity'],
    ['customer_advances', 'TEST-ADVANCES', 'liability'],
  ]) {
    accounts[key] = await rpc(admin, 'save_financial_account', [
      company,
      null,
      code,
      key,
      type,
      true,
      key,
      null,
      true,
    ]);
    if (key !== 'bank')
      await rpc(admin, 'configure_financial_mapping', [
        company,
        key,
        accounts[key].id,
        'Synthetic fixture policy; accountant approval pending',
      ]);
  }
  await rpc(admin, 'configure_financial_policy', [
    company,
    {
      currency_code: 'SAR',
      inventory_system: 'perpetual',
      recoverable_input_vat: true,
      aging_buckets: [30, 60, 90],
    },
    'Synthetic supplied accounting assumptions only',
  ]);
  const bank = await rpc(admin, 'save_bank_account', [
    company,
    null,
    null,
    'Synthetic SAR bank',
    accounts.bank.id,
    'SAR',
  ]);
  await check(
    'mapping configuration is scoped and never fabricates accountant sign-off',
    async () => {
      await assert.rejects(
        rpc(outsider, 'configure_financial_mapping', [
          company,
          'capital',
          accounts.capital.id,
          'denied',
        ]),
        { code: '42501' },
      );
      await assert.rejects(rpc(cashier, 'financial_workspace', [company]), { code: '42501' });
      assert.equal(
        (await rpc(admin, 'financial_workspace', [company])).policy.review_status,
        'pending_accountant_review',
      );
    },
  );
  const openingLines = [
    { account_id: accounts.bank.id, debit: 10000, credit: 0 },
    { account_id: accounts.capital.id, debit: 0, credit: 10000 },
  ];
  let opening = await rpc(accountant, 'prepare_opening_journal', [
    company,
    today,
    randomUUID(),
    openingLines,
  ]);
  await check(
    'opening intake requires an independent reviewer and generic workflow cannot bypass it',
    async () => {
      await assert.rejects(
        rpc(accountant, 'approve_opening_journal', [
          company,
          opening.id,
          opening.version,
          'self approval',
        ]),
        { code: '42501' },
      );
      const submitted = await rpc(accountant, 'save_business_record', [
        company,
        opening.id,
        opening.version,
        { ...opening, status: 'submitted' },
      ]);
      await assert.rejects(
        rpc(accountant, 'save_business_record', [
          company,
          opening.id,
          submitted.version,
          { ...submitted, status: 'approved' },
        ]),
        { code: '42501' },
      );
      opening = await rpc(admin, 'approve_opening_journal', [
        company,
        submitted.id,
        submitted.version,
        'Independent synthetic opening review',
      ]);
    },
  );
  const openingRequest = randomUUID();
  const openingVersion = opening.version;
  opening = await rpc(accountant, 'post_opening_journal', [
    company,
    opening.id,
    openingVersion,
    openingRequest,
  ]);
  await check('opening posts through the existing journal command exactly once', async () => {
    assert.equal(opening.status, 'posted');
    assert.equal(
      (
        await rpc(accountant, 'post_opening_journal', [
          company,
          opening.id,
          openingVersion,
          openingRequest,
        ])
      ).id,
      opening.id,
    );
    assert.equal(
      (
        await one(db, 'SELECT count(*)::int n FROM public.journal_entries WHERE company_id=$1', [
          company,
        ])
      ).n,
      1,
    );
  });
  const draft = await rpc(accountant, 'save_invoice_draft', [
    company,
    customer,
    [{ product_id: service, quantity: 10 }],
    today,
    null,
    randomUUID(),
  ]);
  const invoice = await rpc(accountant, 'issue_invoice', [draft.invoice_id]);
  assert.equal(Number(invoice.total_amount), 1150);
  const receiptRequests = [randomUUID(), randomUUID()];
  for (const [index, amount] of [400, 750].entries()) {
    const args = [
      company,
      customer,
      bank.id,
      amount,
      today,
      [{ invoice_id: invoice.id, amount }],
      'SYNTHETIC-RECEIPT-' + index,
      receiptRequests[index],
    ];
    if (native && index === 0) {
      const results = await Promise.all([
        rpc(accountant, 'record_customer_receipt', args),
        rpc(accountant, 'record_customer_receipt', args),
      ]);
      assert.equal(results[0].id, results[1].id);
    } else await rpc(accountant, 'record_customer_receipt', args);
    if (index === 0)
      assert.deepEqual(await rpc(accountant, 'preview_receivable_control', [company, today]), {
        ledger: 750,
        subledger: 750,
        difference: 0,
      });
  }
  await check(
    'customer receipts settle the recognized invoice without recognizing revenue twice',
    async () => {
      const row = await one(
        db,
        'SELECT amount_due::text due,status FROM public.invoices WHERE id=$1',
        [invoice.id],
      );
      assert.deepEqual(row, { due: '0.00', status: 'paid' });
      assert.equal(
        (
          await rpc(accountant, 'record_customer_receipt', [
            company,
            customer,
            bank.id,
            400,
            today,
            [{ invoice_id: invoice.id, amount: 400 }],
            'SYNTHETIC-RECEIPT-0',
            receiptRequests[0],
          ])
        ).amount,
        400,
      );
      await assert.rejects(
        rpc(accountant, 'record_customer_receipt', [
          company,
          customer,
          bank.id,
          401,
          today,
          [{ invoice_id: invoice.id, amount: 400 }],
          'SYNTHETIC-RECEIPT-0',
          receiptRequests[0],
        ]),
        { code: '22023' },
      );
    },
  );
  const document = {
    branch_id: null,
    supplier_id: supplier,
    invoice_number: 'SYNTHETIC-BILL-1',
    invoice_date: today,
    due_date: today,
    lines: [
      { product_id: product, warehouse_id: warehouse, quantity: 10, unit_cost: 200, vat_rate: 15 },
    ],
  };
  let bill = await rpc(accountant, 'save_supplier_bill', [company, null, null, document]);
  await check(
    'supplier totals are computed from authoritative line arithmetic and duplicate invoices are rejected',
    async () => {
      assert.equal(Number(bill.net_amount), 2000);
      assert.equal(Number(bill.vat_amount), 300);
      assert.equal(Number(bill.total_amount), 2300);
      await assert.rejects(
        rpc(accountant, 'save_supplier_bill', [
          company,
          null,
          null,
          { ...document, total_amount: 1 },
        ]),
        { code: '23505' },
      );
      await assert.rejects(rpc(outsider, 'save_supplier_bill', [company, null, null, document]), {
        code: '42501',
      });
    },
  );
  bill = await rpc(accountant, 'transition_supplier_bill', [
    company,
    bill.id,
    bill.version,
    'submitted',
    randomUUID(),
  ]);
  await assert.rejects(
    rpc(accountant, 'transition_supplier_bill', [
      company,
      bill.id,
      bill.version,
      'approved',
      randomUUID(),
    ]),
    { code: '42501' },
  );
  bill = await rpc(admin, 'transition_supplier_bill', [
    company,
    bill.id,
    bill.version,
    'approved',
    randomUUID(),
  ]);
  const billVersion = bill.version,
    billPost = randomUUID();
  bill = await rpc(accountant, 'transition_supplier_bill', [
    company,
    bill.id,
    billVersion,
    'posted',
    billPost,
  ]);
  await check(
    'supplier posting acquires stock and posts inventory, recoverable VAT and AP atomically once',
    async () => {
      assert.equal(
        (
          await rpc(accountant, 'transition_supplier_bill', [
            company,
            bill.id,
            billVersion,
            'posted',
            billPost,
          ])
        ).id,
        bill.id,
      );
      assert.equal(
        (
          await one(
            db,
            'SELECT quantity_available::int quantity FROM public.inventory WHERE product_id=$1 AND warehouse_id=$2',
            [product, warehouse],
          )
        ).quantity,
        10,
      );
      assert.equal(
        (
          await one(
            db,
            'SELECT count(*)::int n FROM public.inventory_movements WHERE reference_id=$1',
            [bill.id],
          )
        ).n,
        1,
      );
      await assert.rejects(
        rpc(accountant, 'save_supplier_bill', [company, bill.id, bill.version, document]),
        { code: '40001' },
      );
    },
  );
  const supplierPaymentRequest = randomUUID();
  const paymentArgs = [
    company,
    supplier,
    bank.id,
    1000,
    today,
    [{ bill_id: bill.id, amount: 1000 }],
    'SYNTHETIC-AP-PAYMENT',
    supplierPaymentRequest,
  ];
  await assert.rejects(rpc(admin, 'record_supplier_payment', paymentArgs), { code: '42501' });
  const payments = native
    ? await Promise.all([
        rpc(accountant, 'record_supplier_payment', paymentArgs),
        rpc(accountant, 'record_supplier_payment', paymentArgs),
      ])
    : [await rpc(accountant, 'record_supplier_payment', paymentArgs)];
  const supplierPayment = payments[0];
  assert.ok(payments.every((payment) => payment.id === supplierPayment.id));
  await check(
    'supplier settlement is allocated, replay-safe and segregated from approval',
    async () => {
      assert.equal(
        (await rpc(accountant, 'record_supplier_payment', paymentArgs)).id,
        supplierPayment.id,
      );
      await assert.rejects(
        rpc(accountant, 'record_supplier_payment', [
          company,
          supplier,
          bank.id,
          1400,
          today,
          [{ bill_id: bill.id, amount: 1400 }],
          'OVERPAY',
          randomUUID(),
        ]),
        { code: '22023' },
      );
      const statement = await rpc(accountant, 'supplier_statement', [company, supplier, today]);
      assert.equal(statement.balance, 1300);
      assert.equal(statement.entries.length, 2);
      const aging = await as(accountant, (tx) =>
        tx.query('SELECT outstanding::text FROM public.payable_aging($1,$2,NULL)', [
          company,
          today,
        ]),
      );
      assert.deepEqual(aging.rows, [{ outstanding: '1300.00' }]);
    },
  );
  const statementRows = [
    { external_id: 'CAPITAL', amount: 10000 },
    { external_id: 'RECEIPT-1', amount: 400 },
    { external_id: 'RECEIPT-2', amount: 750 },
    { external_id: 'SUPPLIER', amount: -1000 },
    { external_id: 'FEE', amount: -25 },
  ].map((row) => ({ ...row, booked_on: today, description: 'Synthetic bank ' + row.external_id }));
  const importRequest = randomUUID();
  const statement = await rpc(accountant, 'import_bank_statement', [
    company,
    bank.id,
    today,
    today,
    0,
    10125,
    statementRows,
    importRequest,
  ]);
  await check(
    'bank import validates arithmetic and duplicate external identity without posting a journal',
    async () => {
      assert.equal(
        (
          await rpc(accountant, 'import_bank_statement', [
            company,
            bank.id,
            today,
            today,
            0,
            10125,
            statementRows,
            importRequest,
          ])
        ).id,
        statement.id,
      );
      await assert.rejects(
        rpc(accountant, 'import_bank_statement', [
          company,
          bank.id,
          today,
          today,
          0,
          1,
          statementRows,
          randomUUID(),
        ]),
        /overlap|arithmetic/,
      );
    },
  );
  let workspace = await rpc(accountant, 'financial_workspace', [company]);
  const feeLine = workspace.statement_lines.find((line) => line.external_id === 'FEE');
  const feeRequest = randomUUID();
  const fee = await rpc(accountant, 'post_bank_fee', [company, feeLine.id, feeRequest]);
  await check(
    'bank fee posts expense and bank credit with no invented VAT, and replays once',
    async () => {
      assert.equal(fee.amount, 25);
      assert.equal(fee.vat_amount, 0);
      assert.equal(
        (await rpc(accountant, 'post_bank_fee', [company, feeLine.id, feeRequest])).journal_id,
        fee.journal_id,
      );
    },
  );
  workspace = await rpc(accountant, 'financial_workspace', [company]);
  for (const line of workspace.statement_lines.filter((line) => line.external_id !== 'FEE')) {
    const movement = workspace.bank_journal_lines.find(
      (movement) => Number(movement.amount) === Number(line.amount),
    );
    assert.ok(movement, 'Missing real bank movement');
    await rpc(accountant, 'match_bank_statement_line', [
      company,
      line.id,
      [{ journal_line_id: movement.id, amount: line.amount }],
      randomUUID(),
    ]);
  }
  await rpc(admin, 'approve_bank_reconciliation', [
    company,
    statement.id,
    'Independent synthetic bank reconciliation',
  ]);
  await check(
    'bank reconciliation conserves native movements and an approved match is immutable',
    async () => {
      await assert.rejects(
        rpc(accountant, 'unmatch_bank_statement_line', [company, feeLine.id, 'tamper']),
        { code: '55000' },
      );
      await assert.rejects(rpc(outsider, 'financial_workspace', [company]), { code: '42501' });
      const branchWorkspace = await rpc(branchUser, 'financial_workspace', [company]);
      assert.equal(branchWorkspace.bills.length, 0);
      assert.equal(branchWorkspace.statements.length, 0);
    },
  );
  const balances = (
    await db.query(
      `SELECT a.account_code code,sum(l.debit_amount-l.credit_amount)::text balance
    FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id
    JOIN public.chart_of_accounts a ON a.id=l.account_id WHERE j.company_id=$1 AND j.status='posted'
    GROUP BY a.account_code ORDER BY a.account_code`,
      [company],
    )
  ).rows;
  const actual = Object.fromEntries(balances.map((row) => [row.code, Number(row.balance)]));
  const expected = {
    'TEST-BANK': 10125,
    'TEST-AR': 0,
    'TEST-AP': -1300,
    'TEST-INVENTORY': 2000,
    'TEST-INPUT-VAT': 300,
    'TEST-OUTPUT-VAT': -150,
    'TEST-REVENUE': -1000,
    'TEST-FEES': 25,
    'TEST-CAPITAL': -10000,
  };
  await check(
    'seven real business transactions independently produce the requested closing balances',
    async () => {
      assert.deepEqual(actual, expected);
      const debit = Object.values(actual)
        .filter((amount) => amount > 0)
        .reduce((sum, amount) => sum + amount, 0);
      const credit = -Object.values(actual)
        .filter((amount) => amount < 0)
        .reduce((sum, amount) => sum + amount, 0);
      assert.equal(debit, 12450);
      assert.equal(credit, 12450);
      assert.equal(
        (
          await one(db, 'SELECT count(*)::int n FROM public.journal_entries WHERE company_id=$1', [
            company,
          ])
        ).n,
        7,
      );
    },
  );
  const controls = await rpc(accountant, 'read_financial_reconciliation', [company, today]);
  await check(
    'independent AR, AP, bank and inventory subledgers each reconcile to zero',
    async () => {
      for (const key of ['AR', 'AP', 'bank', 'inventory']) {
        assert.equal(controls[key].ready, true);
        assert.equal(controls[key].difference, 0);
      }
    },
  );
  await check('direct table writes and helper execution are denied to clients', async () => {
    await assert.rejects(
      as(accountant, (tx) =>
        tx.query('UPDATE public.supplier_bills SET total_amount=1 WHERE id=$1', [bill.id]),
      ),
      { code: '42501' },
    );
    await assert.rejects(
      as(accountant, (tx) =>
        tx.query("SELECT erpx_private.financial_account($1,'payables')", [company]),
      ),
      { code: '42501' },
    );
    assert.equal(
      (
        await as(branchUser, (tx) =>
          one(tx, 'SELECT count(*)::int n FROM public.supplier_bills WHERE company_id=$1', [
            company,
          ]),
        )
      ).n,
      0,
    );
  });
  // Preserve the measured pre-close evidence above; annual closing is a separate later phase.
  let close = await rpc(admin, 'prepare_financial_year_close', [
    company,
    fiscalStart,
    today,
    randomUUID(),
  ]);
  const preview = await rpc(admin, 'preview_financial_year_close', [company, close.id]);
  assert.equal(preview.pending, 0);
  assert.equal(preview.imbalanced, 0);
  assert.equal(preview.period_result, 975);
  await assert.rejects(
    rpc(admin, 'approve_financial_year_close', [company, close.id, close.version, 'self review']),
    { code: '42501' },
  );
  close = await rpc(reviewer, 'approve_financial_year_close', [
    company,
    close.id,
    close.version,
    'Independent synthetic fiscal-year review',
  ]);
  const closeVersion = close.version,
    closeRequest = randomUUID();
  close = await rpc(admin, 'post_financial_year_close', [
    company,
    close.id,
    closeVersion,
    closeRequest,
  ]);
  await check(
    'annual close transfers only period income and expenses and locks the fiscal year once',
    async () => {
      assert.equal(close.status, 'posted');
      assert.equal(
        (
          await rpc(admin, 'post_financial_year_close', [
            company,
            close.id,
            closeVersion,
            closeRequest,
          ])
        ).id,
        close.id,
      );
      const retained = await one(
        db,
        `SELECT sum(l.credit_amount-l.debit_amount)::text amount FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id WHERE j.company_id=$1 AND l.account_id=$2`,
        [company, accounts.retained_earnings.id],
      );
      assert.equal(Number(retained.amount), 975);
      await assert.rejects(
        rpc(accountant, 'record_customer_receipt', [
          company,
          customer,
          bank.id,
          10,
          today,
          [],
          'LOCKED',
          randomUUID(),
        ]),
        { code: '55000' },
      );
      await assert.rejects(
        rpc(admin, 'set_financial_period', [
          company,
          fiscalStart,
          today,
          false,
          'Ordinary reopen after finalized close',
        ]),
        { code: '55000' },
      );
      await assert.rejects(
        db.query('UPDATE public.products SET cost_price=1 WHERE id=$1', [product]),
        { code: '55000' },
      );
    },
  );
  // Independent exception company: never alter the captured mandatory scenario above.
  const [extra, writer, approver, extraCustomer, extraSupplier, extraProduct, extraWarehouse] =
    Array.from({ length: 7 }, randomUUID);
  await db.query(
    "INSERT INTO public.companies(id,name,currency) VALUES($1,'EXCEPTION TEST COMPANY','SAR')",
    [extra],
  );
  for (const [id, name] of [
    [writer, 'accountant'],
    [approver, 'admin'],
  ]) {
    const role = randomUUID();
    await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [id, id + '@synthetic.test']);
    await db.query(
      'INSERT INTO public.roles(id,company_id,name,permissions) VALUES($1,$2,$3,\'{"all":true}\')',
      [role, extra, name],
    );
    await db.query('INSERT INTO public.users(id,company_id,role_id,email) VALUES($1,$2,$3,$4)', [
      id,
      extra,
      role,
      id + '@synthetic.test',
    ]);
  }
  const extraAccounts = {};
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
    ['customer_advances', 'liability'],
    ['bank_settlement', 'asset'],
  ]) {
    extraAccounts[key] = await rpc(approver, 'save_financial_account', [
      extra,
      null,
      'EX-' + key,
      key,
      type,
      true,
      key,
      null,
      true,
    ]);
    if (key !== 'bank')
      await rpc(approver, 'configure_financial_mapping', [
        extra,
        key,
        extraAccounts[key].id,
        'Explicit synthetic exception policy',
      ]);
  }
  await rpc(approver, 'configure_financial_policy', [
    extra,
    {
      currency_code: 'SAR',
      inventory_system: 'perpetual',
      recoverable_input_vat: true,
      aging_buckets: [10, 20, 40],
    },
    'Synthetic only',
  ]);
  const extraBank = await rpc(approver, 'save_bank_account', [
    extra,
    null,
    null,
    'Exception bank',
    extraAccounts.bank.id,
    'SAR',
  ]);
  await db.query(
    "INSERT INTO public.customers(id,company_id,customer_code,company_name) VALUES($1,$2,'EX','Exception customer')",
    [extraCustomer, extra],
  );
  await db.query(
    "INSERT INTO public.suppliers(id,company_id,supplier_code,company_name) VALUES($1,$2,'EX','Exception supplier')",
    [extraSupplier, extra],
  );
  await db.query(
    "INSERT INTO public.products(id,company_id,sku,product_name,unit_price,cost_price,vat_rate,product_type,track_inventory) VALUES($1,$2,'EX','Exception product',100,100,15,'PRODUCT',true)",
    [extraProduct, extra],
  );
  await db.query(
    "INSERT INTO public.warehouses(id,company_id,name,code) VALUES($1,$2,'Exception warehouse','EX')",
    [extraWarehouse, extra],
  );
  const issueExtra = async () => {
    const draft = await rpc(writer, 'save_invoice_draft', [
      extra,
      extraCustomer,
      [{ product_id: extraProduct, quantity: 1 }],
      today,
      null,
      randomUUID(),
    ]);
    return rpc(writer, 'issue_invoice', [draft.invoice_id]);
  };
  const [invoiceA, invoiceB] = await Promise.all([issueExtra(), issueExtra()]);
  await check(
    'one native receipt allocates several invoices and unapplied advances apply without a second bank debit',
    async () => {
      const receipt = await rpc(writer, 'record_customer_receipt', [
        extra,
        extraCustomer,
        extraBank.id,
        300,
        today,
        [
          { invoice_id: invoiceA.id, amount: 115 },
          { invoice_id: invoiceB.id, amount: 50 },
        ],
        'MULTI+ADVANCE',
        randomUUID(),
      ]);
      assert.equal(receipt.unapplied_amount, 135);
      const request = randomUUID(),
        args = [
          extra,
          receipt.id,
          today,
          [{ invoice_id: invoiceB.id, amount: 65 }],
          'ADVANCE-APPLICATION',
          request,
        ];
      const application = await rpc(writer, 'apply_customer_advance', args);
      assert.equal(application.remaining, 70);
      assert.equal((await rpc(writer, 'apply_customer_advance', args)).id, application.id);
      await assert.rejects(
        rpc(writer, 'apply_customer_advance', [
          extra,
          receipt.id,
          today,
          [{ invoice_id: invoiceB.id, amount: 1 }],
          'OVER-ALLOCATE',
          randomUUID(),
        ]),
        { code: '42501' },
      );
      const statement = await rpc(writer, 'customer_statement', [extra, extraCustomer, today]);
      assert.equal(statement.balance, 0);
      assert.equal(statement.unapplied_advances, 70);
      const bankValue = await one(
        db,
        'SELECT sum(l.debit_amount-l.credit_amount)::text amount FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id WHERE j.company_id=$1 AND l.account_id=$2',
        [extra, extraAccounts.bank.id],
      );
      assert.equal(Number(bankValue.amount), 300);
    },
  );
  await check(
    'legacy single-invoice receipt credits the configured AR control and aging uses configured buckets',
    async () => {
      const invoiceC = await issueExtra();
      await rpc(writer, 'record_invoice_payment', [
        invoiceC.id,
        40,
        'bank_transfer',
        'LEGACY-REFERENCE',
        randomUUID(),
      ]);
      const control = await rpc(writer, 'preview_receivable_control', [extra, today]);
      assert.deepEqual(control, { ledger: 75, subledger: 75, difference: 0 });
      const statement = await rpc(writer, 'customer_statement', [extra, extraCustomer, today]);
      assert.equal(statement.balance, 75);
      const aging = await as(writer, (tx) =>
        tx.query(
          'SELECT outstanding::text,bucket FROM public.financial_receivable_aging($1,$2,NULL)',
          [extra, today],
        ),
      );
      assert.deepEqual(aging.rows, [{ outstanding: '75.00', bucket: 'current' }]);
    },
  );
  let extraBill = await rpc(writer, 'save_supplier_bill', [
    extra,
    null,
    null,
    {
      branch_id: null,
      supplier_id: extraSupplier,
      invoice_number: 'CONCURRENT',
      invoice_date: today,
      due_date: today,
      lines: [
        {
          product_id: extraProduct,
          warehouse_id: extraWarehouse,
          quantity: 20,
          unit_cost: 100,
          vat_rate: 15,
        },
      ],
    },
  ]);
  extraBill = await rpc(writer, 'transition_supplier_bill', [
    extra,
    extraBill.id,
    extraBill.version,
    'submitted',
    randomUUID(),
  ]);
  extraBill = await rpc(approver, 'transition_supplier_bill', [
    extra,
    extraBill.id,
    extraBill.version,
    'approved',
    randomUUID(),
  ]);
  extraBill = await rpc(writer, 'transition_supplier_bill', [
    extra,
    extraBill.id,
    extraBill.version,
    'posted',
    randomUUID(),
  ]);
  await check(
    native
      ? 'two native connections cannot overallocate one supplier bill'
      : 'supplier outstanding allocation is serialized and conserved',
    async () => {
      const pay = () =>
        rpc(writer, 'record_supplier_payment', [
          extra,
          extraSupplier,
          extraBank.id,
          1500,
          today,
          [{ bill_id: extraBill.id, amount: 1500 }],
          'CONCURRENT-ALLOCATION',
          randomUUID(),
        ]);
      if (native) {
        const results = await Promise.allSettled([pay(), pay()]);
        assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
        assert.equal(results.find((x) => x.status === 'rejected').reason.code, '22023');
      } else {
        await pay();
        await assert.rejects(pay(), { code: '22023' });
      }
      const statement = await rpc(writer, 'supplier_statement', [extra, extraSupplier, today]);
      assert.equal(statement.balance, 800);
    },
  );
  await rpc(approver, 'set_financial_period', [extra, today, today, true, 'Synthetic matrix lock']);
  await check(
    'locked periods reject invoice issue, AR receipt, AP payment and inventory receipt with no side effects',
    async () => {
      const before = await one(
        db,
        'SELECT count(*)::int n FROM public.journal_entries WHERE company_id=$1',
        [extra],
      );
      const blocked = await rpc(writer, 'save_invoice_draft', [
        extra,
        extraCustomer,
        [{ product_id: extraProduct, quantity: 1 }],
        today,
        null,
        randomUUID(),
      ]);
      await assert.rejects(rpc(writer, 'issue_invoice', [blocked.invoice_id]), { code: '55000' });
      await assert.rejects(
        rpc(writer, 'record_customer_receipt', [
          extra,
          extraCustomer,
          extraBank.id,
          1,
          today,
          [],
          'LOCKED',
          randomUUID(),
        ]),
        { code: '55000' },
      );
      await assert.rejects(
        rpc(writer, 'record_supplier_payment', [
          extra,
          extraSupplier,
          extraBank.id,
          1,
          today,
          [{ bill_id: extraBill.id, amount: 1 }],
          'LOCKED',
          randomUUID(),
        ]),
        { code: '55000' },
      );
      await assert.rejects(
        rpc(writer, 'receive_stock', [
          extra,
          extraProduct,
          extraWarehouse,
          1,
          'LOCKED',
          randomUUID(),
        ]),
        { code: '55000' },
      );
      assert.deepEqual(
        await one(db, 'SELECT count(*)::int n FROM public.journal_entries WHERE company_id=$1', [
          extra,
        ]),
        before,
      );
      await rpc(approver, 'set_financial_period', [
        extra,
        today,
        today,
        false,
        'Audited independent reopening',
      ]);
    },
  );
  const proof = {
    environment: native
      ? 'isolated native PostgreSQL; synthetic SQL identities'
      : 'PGlite; synthetic SQL identities',
    checks,
    realSupabaseAuthAcceptance: false,
    preClose: {
      transactions: 7,
      balances: actual,
      trialBalance: { debit: 12450, credit: 12450, difference: 0 },
      controls,
    },
    annualClose: {
      separatePhaseAfterPreCloseEvidence: true,
      retainedEarnings: 975,
      status: close.status,
    },
    hostedChanged: false,
  };
  console.log(JSON.stringify(proof));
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
