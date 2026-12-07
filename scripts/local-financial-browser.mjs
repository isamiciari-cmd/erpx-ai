/** Real local Playwright financial workflows. No API response mocks.
 * Offline default; --run --config <explicit local-runtime.private.json>.
 * Creates a separate synthetic company, preserving the measured RPC scenario.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PROJECT,
  ORIGIN,
  loadRuntime,
  validateRuntime,
  verifyLocalMarker,
  localOnlyFetch,
  independentSql,
  readSealedLoginFixture,
  sealLoginFixture,
  readIndependentScenarioEvidence,
  assertPreCloseEvidence,
} from './local-financial-acceptance.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP = 'http://127.0.0.1:5373';
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
class BrowserError extends Error {}
const ensure = (value, code) => {
  if (!value) throw new BrowserError(code);
};
const reads = new Set([
  'financial_workspace',
  'payable_aging',
  'supplier_statement',
  'financial_receivable_aging',
  'customer_statement',
  'opening_balance_aging',
  'read_financial_reconciliation',
  'preview_financial_close',
  'preview_financial_year_close',
  'preview_receivable_control',
  'receivable_aging',
]);
const writes = new Set([
  'prepare_financial_opening',
  'approve_opening_journal',
  'post_opening_journal',
  'save_supplier_bill',
  'transition_supplier_bill',
  'record_supplier_payment',
  'record_customer_receipt',
  'save_bank_account',
  'import_bank_statement',
  'match_bank_statement_line',
  'post_bank_fee',
  'approve_bank_reconciliation',
]);
export function browserRequestAllowed(raw, method, body, actor, company, invoiceIds = new Set()) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  if (url.origin === APP)
    return (
      ['GET', 'HEAD'].includes(method) &&
      !/(?:\/(?:\.env)(?:[.\/]|$)|\.private\.(?:json|dpapi)|\/\.tmp\/infrastructure\/)/i.test(
        decodeURIComponent(url.pathname),
      )
    );
  if (url.origin !== ORIGIN) return false;
  if (url.pathname === '/auth/v1/token' && method === 'POST')
    return url.searchParams.get('grant_type') === 'password'
      ? body?.email === actor.email &&
          typeof body.password === 'string' &&
          Object.keys(body).every((key) =>
            ['email', 'password', 'gotrue_meta_security'].includes(key),
          )
      : url.searchParams.get('grant_type') === 'refresh_token' &&
          typeof body?.refresh_token === 'string';
  if (url.pathname === '/auth/v1/user') return method === 'GET';
  if (url.pathname === '/auth/v1/logout') return method === 'POST';
  if (!url.pathname.startsWith('/rest/v1/')) return false;
  if (['GET', 'HEAD'].includes(method)) return true; // Actual database RLS scopes all reads.
  if (method !== 'POST' || !url.pathname.startsWith('/rest/v1/rpc/')) return false;
  const name = url.pathname.slice('/rest/v1/rpc/'.length);
  if (['get_user_roles', 'get_user_permissions'].includes(name))
    return body?.p_user_id === actor.userId && Object.keys(body).length === 1;
  if (name === 'save_invoice_draft') return body?.p_company_id === company;
  if (name === 'issue_invoice')
    return invoiceIds.has(body?.p_invoice_id) && Object.keys(body).length === 1;
  return (reads.has(name) || writes.has(name)) && body?.p_company === company;
}

async function provision(config, report) {
  const { createClient } = await import('@supabase/supabase-js');
  const clients = [],
    logins = {},
    apis = {};
  const client = (key) => {
    const value = createClient(ORIGIN, key, {
      global: { fetch: localOnlyFetch },
      auth: { persistSession: false, detectSessionInUrl: false, autoRefreshToken: true },
    });
    clients.push(value);
    return value;
  };
  const service = client(config.serviceRoleKey),
    runId = randomUUID();
  const ok = (result, code) => {
    ensure(!result.error && result.data != null, code);
    return result.data;
  };
  const insert = async (table, row) =>
    ok(
      await service.from(table).insert(row).select('*').single(),
      'browser_fixture_' + table + '_failed',
    );
  try {
    for (const actor of ['admin', 'accountant', 'reviewer']) {
      const email = `local.browser.${runId}.${actor}@erpx-ai.com`,
        password = randomBytes(32).toString('base64url');
      const user = ok(
        await service.auth.admin.createUser({ email, password, email_confirm: true }),
        'browser_auth_user_create_failed',
      ).user;
      const api = client(config.anonKey),
        signed = ok(
          await api.auth.signInWithPassword({ email, password }),
          'browser_fixture_real_auth_login_failed',
        );
      ensure(signed.user?.id === user?.id, 'browser_fixture_auth_identity_mismatch');
      report.localJwtExpirySeconds = Number(signed.session?.expires_in);
      logins[actor] = { userId: user.id, email, password };
      apis[actor] = api;
      api.auth.startAutoRefresh();
    }
    const registration = ok(
      await apis.admin.rpc('register_company_account', {
        p_company_name: 'LOCAL BROWSER FINANCIAL ' + runId,
        p_legal_name: '',
        p_tax_id: '',
        p_vat_number: '',
        p_business_sector: 'Synthetic local browser acceptance',
        p_company_size: 'test',
        p_country: 'SA',
        p_city: 'Local',
        p_address: '',
        p_website: '',
        p_branch_name: 'Synthetic branch',
        p_branch_code: 'BROWSER',
        p_subscription_plan: 'trial',
        p_billing_cycle: 'trial',
        p_max_branches: 2,
        p_max_users: 10,
        p_modules: ['finance', 'inventory', 'sales'],
        p_full_name: 'Synthetic Browser Admin',
        p_job_title: '',
        p_mobile_number: '',
      }),
      'browser_company_registration_failed',
    );
    ensure(
      registration.success === true && uuid.test(registration.company_id),
      'browser_company_identity_invalid',
    );
    const company = registration.company_id;
    for (const [label, name, permissions] of [
      ['admin', 'admin', { all: true }],
      [
        'accountant',
        'accountant',
        { finance: true, inventory: true, documents: true, 'finance.periods': true },
      ],
      ['reviewer', 'manager', { all: true }],
    ]) {
      let role = ok(
        await service.from('roles').select('*').eq('company_id', company).eq('name', name),
        'browser_role_lookup_failed',
      )[0];
      if (!role)
        role = await insert('roles', { company_id: company, name, permissions, status: 'active' });
      else
        role = ok(
          await service
            .from('roles')
            .update({
              permissions: { ...(role.permissions || {}), ...permissions },
              status: 'active',
            })
            .eq('company_id', company)
            .eq('id', role.id)
            .select('*')
            .single(),
          'browser_role_grants_failed',
        );
      const row = {
        company_id: company,
        branch_id: null,
        role_id: role.id,
        email: logins[label].email,
        first_name: 'Synthetic',
        last_name: 'Browser ' + label,
        status: 'active',
      };
      if (label === 'admin')
        ok(
          await service
            .from('users')
            .update(row)
            .eq('id', logins[label].userId)
            .select('id')
            .single(),
          'browser_admin_membership_failed',
        );
      else await insert('users', { id: logins[label].userId, ...row });
      const actual = ok(
        await apis[label].rpc('get_user_roles', { p_user_id: logins[label].userId }),
        'browser_fixture_role_read_failed',
      );
      ensure(actual.length === 1 && actual[0].role_name === name, 'browser_fixture_role_mismatch');
    }
    const accounts = {},
      types = {
        bank: 'asset',
        receivables: 'asset',
        payables: 'liability',
        inventory: 'asset',
        input_vat: 'asset',
        output_vat: 'liability',
        revenue: 'revenue',
        bank_fees: 'expense',
        capital: 'equity',
        retained_earnings: 'equity',
        customer_advances: 'liability',
      };
    const rpc = async (name, args) =>
      ok(await apis.admin.rpc(name, args), 'browser_setup_rpc_' + name + '_failed');
    for (const [key, type] of Object.entries(types)) {
      const account = await rpc('save_financial_account', {
        p_company_id: company,
        p_id: null,
        p_code: 'UI-' + key.toUpperCase(),
        p_name: 'Synthetic UI ' + key,
        p_type: type,
        p_active: true,
        p_name_ar: null,
        p_parent: null,
        p_posting: true,
      });
      accounts[key] = account.id;
      if (key !== 'bank')
        await rpc('configure_financial_mapping', {
          p_company: company,
          p_key: key,
          p_account: account.id,
          p_reason: 'Synthetic local UI assumptions; accountant sign-off pending',
        });
    }
    await rpc('configure_financial_policy', {
      p_company: company,
      p_policy: {
        currency_code: 'SAR',
        inventory_system: 'perpetual',
        recoverable_input_vat: true,
        aging_buckets: [30, 60, 90],
      },
      p_reason: 'Explicit synthetic local UI acceptance assumptions only',
    });
    const bank = await rpc('save_bank_account', {
      p_company: company,
      p_id: null,
      p_branch: null,
      p_name: 'Synthetic UI SAR bank',
      p_account: accounts.bank,
      p_currency: 'SAR',
    });
    const warehouse = await insert('warehouses', {
      company_id: company,
      branch_id: null,
      name: 'Synthetic UI company-wide warehouse',
      code: 'UI-STOCK',
      is_active: true,
    });
    const product = await insert('products', {
      company_id: company,
      sku: 'UI-STOCK',
      product_name: 'Synthetic UI stock item',
      unit_price: 300,
      cost_price: 200,
      vat_rate: 15,
      is_active: true,
    });
    const item = await insert('products', {
      company_id: company,
      sku: 'UI-SERVICE',
      product_name: 'Synthetic UI service',
      unit_price: 100,
      cost_price: 0,
      vat_rate: 15,
      product_type: 'SERVICE',
      track_inventory: false,
      is_active: true,
    });
    const customer = await insert('customers', {
        company_id: company,
        customer_code: 'UI-CUSTOMER',
        company_name: 'Synthetic UI customer',
      }),
      supplier = await insert('suppliers', {
        company_id: company,
        supplier_code: 'UI-SUPPLIER',
        company_name: 'Synthetic UI supplier',
      });
    const ids = {
      companyId: company,
      actors: Object.fromEntries(Object.entries(logins).map(([key, value]) => [key, value.userId])),
      accounts,
      bankAccountId: bank.id,
      warehouseId: warehouse.id,
      productId: product.id,
      serviceProductId: item.id,
      customerId: customer.id,
      supplierId: supplier.id,
    };
    const directory = resolve(root, '.tmp/infrastructure/browser-fixture');
    await mkdir(directory, { recursive: true });
    const sealed = resolve(directory, 'local-financial-login.private.dpapi');
    sealLoginFixture(sealed, {
      format: 'erpx_local_financial_login_v1',
      projectId: PROJECT,
      apiUrl: ORIGIN,
      appUrl: APP,
      syntheticOnly: true,
      runId,
      companyId: company,
      ids,
      actors: logins,
    });
    report.companyId = company;
    report.ids = ids;
    report.sealedBrowserLoginFixture = sealed;
    return { company, ids, logins, apis, clients, runId };
  } catch (error) {
    for (const api of clients) api.auth.stopAutoRefresh();
    throw error;
  }
}

async function reuseUnpostedFixture(config, report, progress = false) {
  const sealed = resolve(
    root,
    '.tmp/infrastructure/browser-fixture/local-financial-login.private.dpapi',
  );
  const fixture = readSealedLoginFixture(sealed),
    company = fixture.companyId;
  ensure(
    uuid.test(fixture.runId) && company !== report.sourceCompanyId,
    'existing_browser_fixture_identity_invalid',
  );
  const state = JSON.parse(
    independentSql(
      `SELECT json_build_object('owned',EXISTS(SELECT FROM public.companies WHERE id='${company}'::uuid AND name='LOCAL BROWSER FINANCIAL ${fixture.runId}'),'journals',(SELECT count(*) FROM public.journal_entries WHERE company_id='${company}'::uuid),'invoices',(SELECT count(*) FROM public.invoices WHERE company_id='${company}'::uuid),'bills',(SELECT count(*) FROM public.supplier_bills WHERE company_id='${company}'::uuid),'receipts',(SELECT count(*) FROM public.customer_receipts WHERE company_id='${company}'::uuid),'payments',(SELECT count(*) FROM public.supplier_payments WHERE company_id='${company}'::uuid),'movements',(SELECT count(*) FROM public.inventory_movements WHERE company_id='${company}'::uuid),'statements',(SELECT count(*) FROM public.bank_statements WHERE company_id='${company}'::uuid),'openings',(SELECT count(*) FROM public.business_records WHERE company_id='${company}'::uuid AND module='finance_journal'))`,
    ),
  );
  let previous;
  if (progress) {
    previous = JSON.parse(
      await readFile(
        resolve(root, '.tmp/infrastructure/local-browser-financial-report.json'),
        'utf8',
      ),
    );
    ensure(
      previous.format === report.format &&
        previous.projectId === PROJECT &&
        previous.companyId === company &&
        previous.sourceCompanyId === report.sourceCompanyId &&
        previous.actions.every(
          (action) => action.source === 'browser_ui' && action.companyId === company,
        ),
      'previous_browser_ui_evidence_mismatch',
    );
    const completed = new Set(
      previous.checks.filter((check) => check.status === 'passed').map((check) => check.name),
    );
    const has = (key) => [...completed].some((name) => name.startsWith(key));
    const expected = {
      openings: has('ui_opening_') ? 1 : 0,
      invoices: has('ui_service_invoice_') ? 1 : 0,
      bills: has('ui_supplier_bill_') ? 1 : 0,
      receipts: has('ui_two_customer_') ? 2 : 0,
      payments: has('ui_supplier_payment_') ? 1 : 0,
      movements: has('ui_supplier_bill_') ? 1 : 0,
      statements: previous.actions.some(action=>action.rpc==='import_bank_statement') ? 1 : 0,
    };
    const journals =
      expected.openings +
      expected.invoices +
      expected.receipts +
      expected.bills +
      expected.payments +
      (previous.actions.some(action=>action.rpc==='post_bank_fee')?1:0);
    ensure(
      state.owned === true &&
        Number(state.journals) === journals &&
        Object.entries(expected).every(([key, value]) => Number(state[key]) === value),
      'partial_ui_stage_requires_readonly_review_before_resume',
    );
    for (const [key, value] of Object.entries(fixture.ids)) {
      if (typeof value === 'string')
        ensure(previous.ids[key] === value, 'browser_fixture_catalog_identity_changed');
    }
    fixture.ids = { ...fixture.ids, ...previous.ids };
    report.actions = [...previous.actions];
    report.previousAttempts = [
      ...(previous.previousAttempts || []),
      { finishedAt: previous.finishedAt, failure: previous.failure, checks: previous.checks },
    ];
    report.resumedPassedStages = [...completed];
  } else
    ensure(
      state.owned === true &&
        Object.entries(state)
          .filter(([key]) => key !== 'owned')
          .every(([, value]) => Number(value) === 0),
      'only_empty_unposted_browser_fixture_can_resume',
    );
  const { createClient } = await import('@supabase/supabase-js');
  const clients = [],
    apis = {};
  try {
    for (const [role, login] of Object.entries(fixture.actors)) {
      const api = createClient(ORIGIN, config.anonKey, {
        global: { fetch: localOnlyFetch },
        auth: { persistSession: false, detectSessionInUrl: false, autoRefreshToken: true },
      });
      clients.push(api);
      const signed = await api.auth.signInWithPassword({
        email: login.email,
        password: login.password,
      });
      ensure(
        !signed.error && signed.data.user?.id === login.userId,
        'existing_browser_login_failed',
      );
      report.localJwtExpirySeconds = Number(signed.data.session?.expires_in);
      const membership = await api
        .from('users')
        .select('id,company_id')
        .eq('id', login.userId)
        .single();
      ensure(
        !membership.error && membership.data?.company_id === company,
        'existing_browser_membership_mismatch',
      );
      apis[role] = api;
      api.auth.startAutoRefresh();
    }
    report.companyId = company;
    report.ids = fixture.ids;
    report.sealedBrowserLoginFixture = sealed;
    report.reusedUnpostedFixture = true;
    if (progress) report.reusedUnpostedFixture = false;
    return {
      company,
      ids: fixture.ids,
      logins: fixture.actors,
      apis,
      clients,
      runId: fixture.runId,
      completed: new Set(
        previous?.checks.filter((check) => check.status === 'passed').map((check) => check.name) ||
          [],
      ),
    };
  } catch (error) {
    for (const api of clients) api.auth.stopAutoRefresh();
    throw error;
  }
}

export async function runBrowser(config, reuse = false) {
  validateRuntime(config);
  verifyLocalMarker();
  const directory = resolve(root, '.tmp/infrastructure'),
    artifactDir = resolve(directory, 'financial-browser-artifacts');
  await mkdir(artifactDir, { recursive: true });
  const original = readSealedLoginFixture(
    resolve(directory, 'local-financial-login.private.dpapi'),
  );
  const originalReport = JSON.parse(
    await readFile(resolve(directory, 'local-financial-report.json'), 'utf8'),
  );
  ensure(
    originalReport.passed === true && original.companyId === originalReport.ids?.companyId,
    'passed_original_rpc_scenario_required_before_browser',
  );
  const originalBefore = assertPreCloseEvidence(
    readIndependentScenarioEvidence(originalReport.ids),
    originalReport.ids,
  );
  const report = {
    format: 'erpx_actual_local_financial_browser_v1',
    projectId: PROJECT,
    startedAt: new Date().toISOString(),
    passed: false,
    responseMocks: false,
    realUiPasswordLogin: true,
    sevenTransactionSource: 'browser_ui',
    setupSource: 'real_gotrue_and_master_data_only_native_rpc_or_service_role',
    sourceCompanyId: original.companyId,
    sourceScenarioUnchanged: false,
    originalScenarioCompanyId: original.companyId,
    originalScenarioPreserved: false,
    annualCloseDeferred: true,
    pageErrors: 0,
    failedApiResponses: 0,
    blockedRequests: 0,
    blockedFonts: 0,
    checks: [],
    actions: [],
    loginProgress: [],
    transport: [],
    routes: [],
    screenshots: [],
    limitations: [
      'Synthetic policy assumptions remain pending accountant sign-off.',
      'No external payment, email, AI provider or ZATCA submission is invoked.',
      'All workflow writes occur in a separate synthetic company; original pre-close balances are revalidated.',
    ],
  };
  let fixture, browser, server, lastPage;
  const contexts = [],
    invoiceIds = new Set();
  const stage = async (name, work) => {
    const entry = { name, status: 'running' };
    report.checks.push(entry);
    try {
      if (
        fixture?.completed?.has(name) &&
        name.startsWith('ui_') &&
        !name.startsWith('ui_company_independent_')
      )
        entry.reusedPriorActualUiEvidence = true;
      else await work();
      entry.status = 'passed';
      console.log('PASS ' + name);
    } catch (error) {
      entry.status = 'failed';
      throw error;
    }
  };
  const ok = (result) => {
    ensure(!result.error && result.data != null, 'browser_readonly_rpc_failed');
    return result.data;
  };
  const record = async (page, rpc, action) => {
    const waiting = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/rest/v1/rpc/' + rpc &&
        response.request().method() === 'POST',
      { timeout: 45000 },
    );
    await action();
    const response = await waiting;
    ensure(response.ok(), 'browser_mutation_' + rpc + '_failed');
    const value = await response.json();
    const recordId = value?.id || value?.invoice_id || value?.record_id || null;
    await page.waitForFunction(
      () => !document.querySelector('button[aria-busy="true"]'),
      undefined,
      { timeout: 45000 },
    );
    report.actions.push({
      source: 'browser_ui',
      rpc,
      companyId: fixture.company,
      recordId,
      at: new Date().toISOString(),
    });
    return value;
  };
  const goto = async (page, path) => {
    lastPage = page;
    const primary =
      path === '/finance/invoicing'
        ? '/rest/v1/invoices'
        : path === '/finance/reconciliation'
          ? '/rest/v1/rpc/read_financial_reconciliation'
          : '/rest/v1/rpc/financial_workspace';
    const loaded = page.waitForResponse(
      (response) => new URL(response.url()).pathname === primary,
      { timeout: 45000 },
    );
    await page.goto(APP + path, { waitUntil: 'domcontentloaded' });
    ensure((await loaded).ok(), 'financial_route_source_read_failed');
    await page.locator('main h1').first().waitFor({ state: 'visible', timeout: 45000 });
    await page.waitForFunction(() => !document.querySelector('main .ws-skeleton'), undefined, {
      timeout: 45000,
    });
  };
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const waitSaved = async (page) => {
    await page.waitForFunction(
      () =>
        !Array.from(document.querySelectorAll('button')).some(
          (button) => button.disabled && button.getAttribute('aria-busy') === 'true',
        ),
    );
  };
  const workspace = async () =>
    ok(await fixture.apis.accountant.rpc('financial_workspace', { p_company: fixture.company }));
  const getContext = async (actor) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      locale: 'en-US',
      timezoneId: 'Asia/Riyadh',
    });
    contexts.push(context);
    await context.addInitScript(() => {
      const language = localStorage.getItem('language') || 'en';
      localStorage.setItem('language', language);
      localStorage.setItem('i18nextLng', language);
    });
    await context.route('**/*', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      let body;
      try {
        body = request.postDataJSON();
      } catch {}
      if (
        browserRequestAllowed(
          request.url(),
          request.method(),
          body,
          fixture.logins[actor],
          fixture.company,
          invoiceIds,
        )
      )
        return route.continue();
      if (['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname)) {
        report.blockedFonts++;
        return route.abort();
      }
      report.blockedRequests++;
      return route.abort();
    });
    const page = await context.newPage();
    lastPage = page;
    page.setDefaultTimeout(30000);
    page.on('pageerror', () => {
      report.pageErrors++;
    });
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (url.origin === ORIGIN && report.transport.length < 200)
        report.transport.push({
          actor,
          path: url.pathname,
          method: response.request().method(),
          status: response.status(),
        });
      if (url.origin === ORIGIN && url.pathname.startsWith('/rest/v1/') && response.status() >= 400)
        report.failedApiResponses++;
    });
    const progress = (phase) =>
      report.loginProgress.push({ actor, phase, at: new Date().toISOString() });
    progress('navigate');
    await page.goto(APP + '/login', { waitUntil: 'domcontentloaded' });
    progress('waiting_username');
    await page.locator('#email').fill(fixture.logins[actor].email.slice(0, -'@erpx-ai.com'.length));
    progress('username_filled');
    await page.locator('#password').fill(fixture.logins[actor].password);
    await page.locator('button[type="submit"]').click();
    progress('submitted');
    await page.waitForURL((url) => url.origin === APP && !url.pathname.startsWith('/login'), {
      timeout: 60000,
    });
    await page.locator('main').waitFor({ state: 'visible', timeout: 45000 });
    progress('authenticated_route');
    return page;
  };
  try {
    await stage(
      'separate_synthetic_company_and_explicit_master_setup_without_journal_inserts',
      async () => {
        fixture = reuse
          ? await reuseUnpostedFixture(config, report, reuse === 'progress')
          : await provision(config, report);
        ensure(fixture.company !== original.companyId, 'browser_company_must_be_separate');
      },
    );
    const { createServer } = await import('vite'),
      { default: react } = await import('@vitejs/plugin-react'),
      { default: tailwindcss } = await import('@tailwindcss/vite');
    server = await createServer({
      root,
      configFile: false,
      envDir: false,
      envPrefix: 'ERPX_LOCAL_UNUSED_',
      plugins: [react(), tailwindcss()],
      resolve: { alias: { '@': resolve(root, 'src') } },
      define: {
        'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(ORIGIN),
        'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(config.anonKey),
        'import.meta.env.VITE_DEMO_MODE': JSON.stringify('false'),
      },
      server: { host: '127.0.0.1', port: 5373, strictPort: true },
    });
    await server.listen();
    const { chromium } = await import('playwright');
    browser = await chromium.launch({ headless: true });
    let accountant, admin;
    await stage('actual_ui_password_login_two_authorized_actors', async () => {
      accountant = await getContext('accountant');
      admin = await getContext('admin');
    });
    const today = independentSql('SELECT current_date::text');
    await stage('ui_opening_csv_draft_reload_separate_review_and_native_post', async () => {
      await goto(accountant, '/finance/opening-balances');
      await accountant.locator('#opening-date').fill(today);
      await accountant.locator('#opening-csv').setInputFiles({
        name: 'synthetic-opening.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('account_code,debit,credit\nUI-BANK,10000,0\nUI-CAPITAL,0,10000\n'),
      });
      const opening = await record(accountant, 'prepare_financial_opening', () =>
        button(accountant, 'Save draft for approval').click(),
      );
      fixture.ids.openingId = opening.id;
      await goto(admin, '/finance/opening-balances');
      await button(admin, opening.reference).click();
      await button(admin, 'Approve opening balances').click();
      await admin
        .locator('#opening-approval-reason')
        .fill('Independent actual UI synthetic opening review');
      await record(admin, 'approve_opening_journal', () =>
        admin.locator('#opening-action-form button[type="submit"]').click(),
      );
      await goto(accountant, '/finance/opening-balances');
      await button(accountant, opening.reference).click();
      await button(accountant, 'Post opening balances').click();
      await record(accountant, 'post_opening_journal', () =>
        accountant.locator('#opening-action-form button[type="submit"]').click(),
      );
    });
    let invoice;
    await stage('ui_service_invoice_draft_saved_reloaded_and_issued', async () => {
      await goto(accountant, '/finance/invoicing');
      await button(accountant, 'New draft').first().click();
      await accountant.locator('#draft-customer').selectOption(fixture.ids.customerId);
      await accountant.locator('#draft-product-0').selectOption(fixture.ids.serviceProductId);
      await accountant.locator('#draft-quantity-0').fill('10');
      await accountant.locator('#draft-due').fill(today);
      const draft = await record(accountant, 'save_invoice_draft', () =>
        accountant.locator('button[form="invoice-draft-form"][type="submit"]').click(),
      );
      invoiceIds.add(draft.invoice_id);
      fixture.ids.invoiceId = draft.invoice_id;
      await goto(accountant, '/finance/invoicing');
      await button(accountant, draft.invoice_number).click();
      await accountant
        .getByRole('dialog')
        .getByRole('button', { name: 'Issue invoice', exact: true })
        .click();
      invoice = await record(accountant, 'issue_invoice', () =>
        accountant
          .getByRole('alertdialog')
          .getByRole('button', { name: 'Issue invoice', exact: true })
          .click(),
      );
      ensure(Number(invoice.total_amount) === 1150, 'ui_invoice_total_mismatch');
    });
    if (!invoice)
      invoice = ok(
        await fixture.apis.accountant
          .from('invoices')
          .select('*')
          .eq('id', fixture.ids.invoiceId)
          .eq('company_id', fixture.company)
          .single(),
      );
    await stage('ui_two_customer_receipts_400_750_saved_and_reloaded', async () => {
      for (const amount of ['400', '750']) {
        await goto(accountant, '/finance/accounts-receivable');
        await button(accountant, 'Record customer bank receipt').click();
        await accountant.locator('#receipt-customer').selectOption(fixture.ids.customerId);
        await accountant.locator('#receipt-bank').selectOption(fixture.ids.bankAccountId);
        await accountant.locator('#receipt-amount').fill(amount);
        await accountant.locator('#receipt-date').fill(today);
        await accountant.locator('#receipt-reference').fill('UI-RECEIPT-' + amount);
        await accountant
          .getByRole('spinbutton', {
            name: new RegExp(invoice.invoice_number.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
          })
          .fill(amount);
        await record(accountant, 'record_customer_receipt', () =>
          accountant.getByRole('dialog').locator('button[type="submit"]').click(),
        );
        await accountant.getByRole('dialog').waitFor({ state: 'hidden' });
      }
    });
    const billNumber = 'UI-BILL-' + fixture.runId.slice(0, 8);
    await stage('ui_supplier_bill_draft_reload_review_post_and_actual_stock', async () => {
      await goto(accountant, '/finance/accounts-payable');
      await button(accountant, 'New supplier invoice').click();
      await accountant.locator('#bill-supplier').selectOption(fixture.ids.supplierId);
      await accountant.locator('#bill-number').fill(billNumber);
      await accountant.locator('#bill-date').fill(today);
      await accountant.locator('#bill-due').fill(today);
      await accountant.locator('#bill-product-0').selectOption(fixture.ids.productId);
      await accountant.locator('#bill-warehouse-0').selectOption(fixture.ids.warehouseId);
      await accountant.locator('#bill-quantity-0').fill('10');
      await accountant.locator('#bill-unit_cost-0').fill('200');
      await accountant.locator('#bill-vat_rate-0').fill('15');
      const bill = await record(accountant, 'save_supplier_bill', () =>
        accountant.locator('button[form="supplier-bill-form"][type="submit"]').click(),
      );
      fixture.ids.supplierBillId = bill.id;
      const transition = async (page, label) => {
        await goto(page, '/finance/accounts-payable');
        await button(page, billNumber).click();
        await page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
        return record(page, 'transition_supplier_bill', () =>
          page
            .getByRole('alertdialog')
            .getByRole('button', { name: 'Confirm', exact: true })
            .click(),
        );
      };
      await transition(accountant, 'Submit for review');
      await transition(admin, 'Approve');
      await transition(accountant, 'Post to ledger');
    });
    await stage('ui_supplier_payment_1000_allocated_and_persisted', async () => {
      await goto(accountant, '/finance/accounts-payable');
      await button(accountant, 'Record supplier payment').click();
      await accountant.locator('#payment-supplier').selectOption(fixture.ids.supplierId);
      await accountant.locator('#payment-bank').selectOption(fixture.ids.bankAccountId);
      await accountant.locator('#payment-amount').fill('1000');
      await accountant.locator('#payment-date').fill(today);
      await accountant.locator('#payment-reference').fill('UI-AP-1000');
      await accountant.locator('#allocation-' + fixture.ids.supplierBillId).fill('1000');
      const paid = await record(accountant, 'record_supplier_payment', () =>
        accountant.locator('button[form="supplier-payment-form"][type="submit"]').click(),
      );
      fixture.ids.supplierPaymentId = paid.id;
    });
    await stage('ui_bank_statement_import_fee_post_matching_and_separate_approval', async () => {
      const rows = [
        ['CAPITAL', 10000], ['RECEIPT-400', 400], ['RECEIPT-750', 750], ['SUPPLIER', -1000], ['FEE', -25],
      ];
      await goto(accountant, '/finance/cash-bank');
      if(!fixture.ids.statementId){
      await button(accountant, 'Import bank statement').click();
      await accountant.locator('#import-bank').selectOption(fixture.ids.bankAccountId);
      await accountant.locator('#import-start').fill(today);
      await accountant.locator('#import-end').fill(today);
      await accountant.locator('#import-opening').fill('0');
      await accountant.locator('#import-closing').fill('10125');
      await accountant.locator('#bank-csv').setInputFiles({
        name: 'synthetic-bank.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(
          'external_id,booked_on,description,amount\n' +
            rows.map(([id, amount]) => `${id},${today},Synthetic UI ${id},${amount}`).join('\n'),
        ),
      });
      const statement = await record(accountant, 'import_bank_statement', () =>
        accountant.locator('button[form="bank-import-form"][type="submit"]').click(),
      );
      fixture.ids.statementId = statement.id;
      }else{const existing=(await workspace()).statements.find(row=>row.id===fixture.ids.statementId);ensure(existing&&existing.bank_account_id===fixture.ids.bankAccountId&&Number(existing.opening_balance)===0&&Number(existing.closing_balance)===10125,'existing_ui_statement_identity_mismatch');}
      await goto(accountant, '/finance/cash-bank');
      await button(accountant, 'Details').click();
      const feeState=(await workspace()).statement_lines.find(row=>row.statement_id===fixture.ids.statementId&&row.external_id==='FEE');ensure(feeState,'existing_ui_fee_line_missing');
      if(Number(feeState.matched_amount)===0){
      const feeRow = accountant.getByRole('dialog').getByRole('row').filter({ has:accountant.getByText('FEE',{exact:true}) });
      await feeRow.getByRole('button', { name: 'Post bank fee adjustment', exact: true }).click();
      await record(accountant, 'post_bank_fee', () =>
        accountant.locator('button[form="bank-action-form"][type="submit"]').click(),
      );
      }else ensure(Number(feeState.matched_amount)===-25&&report.actions.some(action=>action.rpc==='post_bank_fee'),'existing_ui_fee_evidence_mismatch');
      for (const [externalId, amount] of rows.filter(([id]) => id !== 'FEE')) {
        const data = await workspace();
        const line=data.statement_lines.find(row=>row.statement_id===fixture.ids.statementId&&row.external_id===externalId);ensure(line,'existing_ui_bank_line_missing');if(Number(line.matched_amount)===amount)continue;
        const
          movement = data.bank_journal_lines.find(
            (row) => row.account_id === fixture.ids.accounts.bank && Number(row.amount) === amount,
          );
        ensure(movement, 'ui_actual_bank_movement_missing');
        await accountant
          .getByRole('dialog')
          .getByRole('row')
          .filter({ has:accountant.getByText(externalId,{exact:true}) })
          .getByRole('button', { name: 'Match to posted journal lines', exact: true })
          .click();
        await accountant.locator('#match-' + movement.id).fill(String(amount));
        await record(accountant, 'match_bank_statement_line', () =>
          accountant.locator('button[form="bank-match-form"][type="submit"]').click(),
        );
      }
      if((await workspace()).statements.find(row=>row.id===fixture.ids.statementId)?.status==='approved')return;
      await goto(admin, '/finance/cash-bank');
      await button(admin, 'Details').click();
      await admin
        .getByRole('dialog')
        .getByRole('button', { name: 'Approve bank reconciliation', exact: true })
        .click();
      await admin
        .locator('#bank-action-reason')
        .fill('Independent actual UI synthetic bank review');
      await record(admin, 'approve_bank_reconciliation', () =>
        admin.locator('button[form="bank-action-form"][type="submit"]').click(),
      );
    });
    await stage(
      'ui_company_independent_ledger_balances_and_original_scenario_unchanged',
      async () => {
        report.preClose = assertPreCloseEvidence(
          readIndependentScenarioEvidence(fixture.ids),
          fixture.ids,
        );
        const result = ok(
          await fixture.apis.accountant.rpc('read_financial_reconciliation', {
            p_company: fixture.company,
            p_as_of: today,
          }),
        );
        ensure(
          ['AR', 'AP', 'bank', 'inventory'].every(
            (key) => result[key]?.ready && Number(result[key].difference) === 0,
          ),
          'ui_company_reconciliation_failed',
        );
        report.preClose.reconciliation = result;
        const after = assertPreCloseEvidence(
          readIndependentScenarioEvidence(originalReport.ids),
          originalReport.ids,
        );
        ensure(
          JSON.stringify(after) === JSON.stringify(originalBefore),
          'original_rpc_scenario_changed',
        );
        report.originalScenarioPreserved = true;
        report.sourceScenarioUnchanged = true;
      },
    );
    await stage('actual_financial_routes_english_arabic_desktop_mobile_no_overflow', async () => {
      const routes = [
        '/finance/accounts-receivable',
        '/finance/accounts-payable',
        '/finance/cash-bank',
        '/finance/opening-balances',
        '/finance/periods',
        '/finance/reconciliation',
        '/finance/configuration',
      ];
      for (const lang of ['en', 'ar'])
        for (const width of [1440, 390])
          for (const path of routes) {
            await accountant.setViewportSize({ width, height: 1000 });
            await accountant.evaluate((lang) => {
              localStorage.setItem('language', lang);
              localStorage.setItem('i18nextLng', lang);
            }, lang);
            await goto(accountant, path);
            await waitSaved(accountant);
            await accountant.waitForFunction(
              (lang) => document.documentElement.dir === (lang === 'ar' ? 'rtl' : 'ltr'),
              lang,
            );
            ensure(
              (await accountant.locator('main .ws-error:visible').count()) === 0,
              'financial_route_rendered_error',
            );
            const fits = await accountant.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth + 2,
            );
            ensure(fits, 'financial_route_horizontal_overflow');
            const name = lang + '-' + width + '-' + path.split('/').at(-1) + '.png';
            await accountant.screenshot({
              path: resolve(artifactDir, name),
              fullPage: true,
              mask: [accountant.locator('input[type="password"]'), accountant.locator('#email')],
            });
            report.screenshots.push('financial-browser-artifacts/' + name);
            report.routes.push({ path, language: lang, width, loaded: true, overflow: false });
          }
    });
    ensure(
      report.pageErrors === 0 && report.failedApiResponses === 0 && report.blockedRequests === 0,
      'browser_runtime_network_or_permission_error',
    );
    report.passed = true;
  } catch (error) {
    report.failure = {
      code:
        error instanceof BrowserError
          ? error.message
          : error?.name === 'TimeoutError'
            ? 'ui_timeout_details_withheld'
            : 'local_browser_failed_details_withheld',
      stage: report.checks.find((row) => row.status === 'failed')?.name || 'startup',
    };
    if (lastPage)
      try {
        await lastPage.screenshot({
          path: resolve(artifactDir, 'failure.png'),
          fullPage: true,
          mask: [lastPage.locator('input[type="password"]'), lastPage.locator('#email')],
        });
        report.screenshots.push('financial-browser-artifacts/failure.png');
      } catch {}
  } finally {
    for (const context of contexts) await context.close();
    if (browser) await browser.close();
    if (server) await server.close();
    for (const api of fixture?.clients || []) api.auth.stopAutoRefresh();
    report.finishedAt = new Date().toISOString();
    await writeFile(
      resolve(directory, 'local-browser-financial-report.json'),
      JSON.stringify(report, null, 2) + '\n',
    );
  }
  return report;
}
export async function main(args = process.argv.slice(2)) {
  if (!args.length || (args.length === 1 && args[0] === '--plan')) {
    console.log(
      JSON.stringify({
        mode: 'offline_plan',
        projectId: PROJECT,
        realUI: true,
        responseMocks: false,
        configRead: false,
        writesPerformed: false,
        existingScenarioFinancialWrites: false,
        separateSyntheticCompany: true,
        providerCalls: false,
        annualClose: false,
      }),
    );
    return;
  }
  ensure(
    (args.length === 3 ||
      (args.length === 4 &&
        ['--reuse-unposted-fixture', '--resume-browser-fixture'].includes(args[3]))) &&
      args[0] === '--run' &&
      args[1] === '--config',
    'use_plan_or_explicit_local_run',
  );
  const report = await runBrowser(
    await loadRuntime(resolve(args[2])),
    args[3] === '--resume-browser-fixture' ? 'progress' : args[3] === '--reuse-unposted-fixture',
  );
  console.log(
    JSON.stringify({
      passed: report.passed,
      checks: report.checks.filter((row) => row.status === 'passed').length,
      report: '.tmp/infrastructure/local-browser-financial-report.json',
      ...(report.failure ? { failure: report.failure } : {}),
    }),
  );
  if (!report.passed) process.exitCode = 1;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch((error) => {
    console.error(
      JSON.stringify({
        passed: false,
        code:
          error instanceof BrowserError ? error.message : 'local_browser_failed_details_withheld',
      }),
    );
    process.exitCode = 1;
  });
