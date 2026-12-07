/** Actual GoTrue + PostgREST financial acceptance against the disposable local stack.
 * Offline by default. No .env loading, JWT minting, financial SQL writes or annual close.
 * Root executes after integration: --run --config <explicit local-runtime.private.json>.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdir, lstat, rename } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT = 'erpx-ai-sprint2b-20261205';
export const ORIGIN = 'http://127.0.0.1:56321';
export const CONTAINER = 'supabase_db_' + PROJECT;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
class AcceptanceError extends Error {}
const ensure = (condition, code) => {
  if (!condition) throw new AcceptanceError(code);
};
const options = {
  encoding: 'utf8',
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
  timeout: 30000,
};

export function validateRuntime(config) {
  ensure(config?.projectId === PROJECT && config.apiUrl === ORIGIN, 'pinned_local_api_required');
  let target;
  try {
    target = new URL(config.databaseUrl);
  } catch {
    throw new AcceptanceError('pinned_local_database_required');
  }
  ensure(
    ['postgres:', 'postgresql:'].includes(target.protocol) &&
      target.hostname === '127.0.0.1' &&
      target.port === '56322' &&
      target.pathname === '/postgres',
    'pinned_local_database_required',
  );
  ensure(config.dbContainer === CONTAINER, 'pinned_docker_container_required');
  ensure(config.appUrl === 'http://127.0.0.1:5373', 'pinned_local_app_required');
  ensure(
    typeof config.anonKey === 'string' &&
      config.anonKey.length > 30 &&
      typeof config.serviceRoleKey === 'string' &&
      config.serviceRoleKey.length > 30 &&
      config.anonKey !== config.serviceRoleKey,
    'local_keys_required',
  );
  return config;
}
export function verifyLocalMarker(run = execFileSync) {
  const state = run(
    'docker',
    [
      'inspect',
      '--format',
      '{{.Name}}|{{.State.Running}}|{{index .Config.Labels "com.supabase.cli.project"}}|{{json .HostConfig.PortBindings}}',
      CONTAINER,
    ],
    options,
  ).trim();
  const [name, running, label, rawBindings] = state.split('|');
  ensure(
    name === '/' + CONTAINER && running === 'true' && label === PROJECT,
    'owned_local_docker_label_required',
  );
  let bindings;
  try {
    bindings = JSON.parse(rawBindings)['5432/tcp'];
  } catch {
    throw new AcceptanceError('loopback_database_binding_required');
  }
  ensure(
    bindings?.length &&
      bindings.every((row) => row.HostIp === '127.0.0.1' && row.HostPort === '56322'),
    'loopback_database_binding_required',
  );
  const marker = run(
    'docker',
    [
      'exec',
      CONTAINER,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-X',
      '-qAt',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      "SELECT project_id||'|'||synthetic_only::text FROM private.erpx_local_environment WHERE singleton",
    ],
    options,
  ).trim();
  ensure(marker === PROJECT + '|true', 'disposable_database_marker_required');
}
export async function localOnlyFetch(input, init = {}) {
  const url = new URL(
    typeof input === 'string' || input instanceof URL ? String(input) : input.url,
  );
  ensure(url.origin === ORIGIN && !url.username && !url.password, 'nonlocal_request_refused');
  return fetch(input, {
    ...init,
    redirect: 'error',
    signal: init.signal || AbortSignal.timeout(30000),
  });
}
export function independentSql(sql, run = execFileSync) {
  ensure(
    /^SELECT\b/i.test(sql.trim()) &&
      !sql.includes(';') &&
      !/\b(insert|update|delete|alter|drop|create|grant|revoke|copy|call|do)\b/i.test(sql),
    'independent_evidence_must_be_readonly',
  );
  return run(
    'docker',
    [
      'exec',
      CONTAINER,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-X',
      '-qAt',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      'BEGIN READ ONLY;' + sql + ';ROLLBACK',
    ],
    options,
  ).trim();
}
export async function loadRuntime(filename) {
  ensure(
    basename(filename) === 'local-runtime.private.json',
    'explicit_private_local_config_required',
  );
  const stat = await lstat(filename);
  ensure(stat.isFile() && !stat.isSymbolicLink() && stat.size < 16384, 'unsafe_local_config');
  return validateRuntime(JSON.parse((await readFile(filename, 'utf8')).replace(/^\uFEFF/, '')));
}

// Plaintext exists only in process memory/stdin. ProtectedData is bound to the
// current Windows user; only that owner and SYSTEM retain access to the blob.
const sealScript = `
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$envelope=ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
$plain=[Text.Encoding]::UTF8.GetBytes(($envelope.payload|ConvertTo-Json -Depth 30 -Compress))
$entropy=[Text.Encoding]::UTF8.GetBytes('${PROJECT}')
$cipher=[Security.Cryptography.ProtectedData]::Protect($plain,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
[Array]::Clear($plain,0,$plain.Length)
$temporary=$envelope.path+'.'+[Guid]::NewGuid().ToString('N')+'.encrypted.tmp'
$backup=$envelope.path+'.'+[Guid]::NewGuid().ToString('N')+'.encrypted.previous'
$owner=[Security.Principal.WindowsIdentity]::GetCurrent().User
function Assert-PrivateAcl($path) {
 $actual=Get-Acl -LiteralPath $path
 if(-not $actual.AreAccessRulesProtected) { throw 'acl' }
 foreach($rule in $actual.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) { if($rule.IdentityReference.Value -ne $owner.Value -and $rule.IdentityReference.Value -ne 'S-1-5-18') { throw 'acl' } }
}
try {
 [IO.File]::WriteAllBytes($temporary,$cipher)
 & icacls.exe $temporary '/inheritance:r' '/grant:r' ('*'+$owner.Value+':(F)') '*S-1-5-18:(F)' '/Q' | Out-Null
 if($LASTEXITCODE -ne 0) { throw 'acl' }
 Assert-PrivateAcl $temporary
 if([IO.File]::Exists($envelope.path)) { [IO.File]::Replace($temporary,$envelope.path,$backup,$true) }
 else { [IO.File]::Move($temporary,$envelope.path) }
 Assert-PrivateAcl $envelope.path
} finally {
 if([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) }
 if([IO.File]::Exists($backup)) { [IO.File]::Delete($backup) }
}
`;
export function sealLoginFixture(filename, payload, run = execFileSync) {
  ensure(process.platform === 'win32', 'windows_dpapi_required_for_login_fixture');
  try {
    run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', sealScript], {
      ...options,
      stdio: ['pipe', 'pipe', 'pipe'],
      input: JSON.stringify({ path: resolve(filename), payload }),
    });
  } catch {
    throw new AcceptanceError('dpapi_seal_or_owner_acl_failed');
  }
}
/** For local browser/DR harness imports only. Never print the returned object. */
export function readSealedLoginFixture(filename, run = execFileSync) {
  ensure(
    process.platform === 'win32' && basename(filename) === 'local-financial-login.private.dpapi',
    'sealed_local_fixture_required',
  );
  const script = `
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$path=[Console]::In.ReadToEnd()
$owner=[Security.Principal.WindowsIdentity]::GetCurrent().User
$acl=Get-Acl -LiteralPath $path
if(-not $acl.AreAccessRulesProtected) { throw 'acl' }
foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) { if($rule.IdentityReference.Value -ne $owner.Value -and $rule.IdentityReference.Value -ne 'S-1-5-18') { throw 'acl' } }
$bytes=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($path),[Text.Encoding]::UTF8.GetBytes('${PROJECT}'),[Security.Cryptography.DataProtectionScope]::CurrentUser)
[Console]::Out.Write([Text.Encoding]::UTF8.GetString($bytes))
[Array]::Clear($bytes,0,$bytes.Length)
`;
  try {
    const value = JSON.parse(
      run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        ...options,
        stdio: ['pipe', 'pipe', 'pipe'],
        input: resolve(filename),
      }),
    );
    ensure(
      value.projectId === PROJECT &&
        value.apiUrl === ORIGIN &&
        uuid.test(value.companyId) &&
        value.syntheticOnly === true,
      'sealed_fixture_identity_invalid',
    );
    return value;
  } catch {
    throw new AcceptanceError('dpapi_unseal_or_owner_acl_failed');
  }
}

export function readIndependentScenarioEvidence(ids, run = execFileSync) {
  for (const key of ['companyId', 'productId', 'warehouseId', 'supplierBillId', 'invoiceId', 'statementId']) ensure(uuid.test(ids[key]), 'scenario_evidence_identity_invalid');
  const company = ids.companyId, product = ids.productId, warehouse = ids.warehouseId, bill = ids.supplierBillId, invoice = ids.invoiceId, statement = ids.statementId;
  return JSON.parse(independentSql(`SELECT json_build_object('balances',(SELECT jsonb_object_agg(x.id,x.balance) FROM (SELECT a.id,coalesce(sum(l.debit_amount-l.credit_amount) FILTER (WHERE j.status='posted'),0) balance FROM public.chart_of_accounts a LEFT JOIN public.journal_entry_lines l ON l.account_id=a.id LEFT JOIN public.journal_entries j ON j.id=l.journal_entry_id WHERE a.company_id='${company}'::uuid GROUP BY a.id) x),'journals',(SELECT count(*) FROM public.journal_entries WHERE company_id='${company}'::uuid AND status='posted'),'inventory_quantity',(SELECT coalesce(sum(i.quantity_available),0) FROM public.inventory i JOIN public.products p ON p.id=i.product_id JOIN public.warehouses w ON w.id=i.warehouse_id WHERE p.company_id='${company}'::uuid AND w.company_id='${company}'::uuid AND i.product_id='${product}'::uuid AND i.warehouse_id='${warehouse}'::uuid),'stock_receipts',(SELECT count(*) FROM public.inventory_movements WHERE reference_id='${bill}'::uuid),'invoice_due',(SELECT amount_due FROM public.invoices WHERE id='${invoice}'::uuid AND company_id='${company}'::uuid),'statement_status',(SELECT status FROM public.bank_statements WHERE id='${statement}'::uuid AND company_id='${company}'::uuid))`, run));
}
export function assertPreCloseEvidence(evidence, ids) {
  const expected = { bank: 10125, receivables: 0, payables: -1300, inventory: 2000, input_vat: 300, output_vat: -150, revenue: -1000, bank_fees: 25, capital: -10000, retained_earnings: 0, customer_advances: 0 };
  ensure(Object.keys(expected).every(key => uuid.test(ids.accounts?.[key])), 'scenario_control_account_identity_invalid');
  const balances = Object.fromEntries(Object.keys(expected).map(key => [key, Number(evidence.balances[ids.accounts[key]])]));
  ensure(Object.entries(expected).every(([key, value]) => balances[key] === value), 'independent_ledger_balance_mismatch');
  const values = Object.values(evidence.balances).map(Number);
  const debit = values.filter(value => value > 0).reduce((sum, value) => sum + value, 0), credit = -values.filter(value => value < 0).reduce((sum, value) => sum + value, 0);
  ensure(debit === 12450 && credit === 12450 && Number(evidence.journals) === 7, 'independent_trial_balance_or_post_count_mismatch');
  ensure(Number(evidence.inventory_quantity) === 10 && Number(evidence.stock_receipts) === 1 && Number(evidence.invoice_due) === 0 && evidence.statement_status === 'approved', 'independent_subledger_evidence_mismatch');
  return { balances, trialBalance: { debit, credit }, postedJournalCount: Number(evidence.journals), inventoryQuantity: Number(evidence.inventory_quantity), stockReceiptCount: Number(evidence.stock_receipts), invoiceDue: Number(evidence.invoice_due), statementStatus: evidence.statement_status };
}
export async function resumeEvidence(config) {
  validateRuntime(config); verifyLocalMarker();
  const directory = resolve(root, '.tmp/infrastructure'), reportFile = resolve(directory, 'local-financial-report.json'), sealedFile = resolve(directory, 'local-financial-login.private.dpapi');
  const stat = await lstat(reportFile); ensure(stat.isFile() && !stat.isSymbolicLink() && stat.size < 200000, 'original_evidence_report_required');
  const report = JSON.parse(await readFile(reportFile, 'utf8'));
  ensure(report.format === 'erpx_actual_local_financial_acceptance_v1' && report.projectId === PROJECT && report.annualCloseDeferred === true && report.preClose, 'original_scenario_report_required');
  ensure(report.passed === false && report.failure === 'dpapi_seal_or_owner_acl_failed' && report.checks.at(-1)?.name === 'independent_docker_sql_balances_trial_balance_and_subledger_evidence' && report.checks.at(-1)?.status === 'failed' && report.checks.slice(0, -1).every(row => row.status === 'passed'), 'only_original_sealing_failure_can_resume');
  const fixture = readSealedLoginFixture(sealedFile), ids = report.ids;
  ensure(fixture.companyId === ids.companyId && fixture.ids?.companyId === ids.companyId, 'sealed_company_evidence_mismatch');
  for (const key of ['warehouseId', 'productId', 'serviceProductId', 'customerId', 'supplierId', 'bankAccountId', 'openingId', 'invoiceId', 'supplierBillId', 'supplierPaymentId', 'statementId']) ensure(uuid.test(ids[key]) && (!fixture.ids[key] || fixture.ids[key] === ids[key]), 'sealed_document_evidence_mismatch');
  for (const role of ['admin', 'accountant', 'reviewer']) ensure(fixture.actors?.[role]?.userId === ids.actors?.[role] && typeof fixture.actors[role].password === 'string', 'sealed_actor_evidence_mismatch');
  for (const [key, account] of Object.entries(ids.accounts || {})) ensure(uuid.test(account) && fixture.ids.accounts?.[key] === account, 'sealed_account_evidence_mismatch');
  const evidence = readIndependentScenarioEvidence(ids), verified = assertPreCloseEvidence(evidence, ids);
  const { createClient } = await import('@supabase/supabase-js');
  const api = createClient(ORIGIN, config.anonKey, { global: { fetch: localOnlyFetch }, auth: { persistSession: false, detectSessionInUrl: false, autoRefreshToken: false } });
  try {
    const login = fixture.actors.accountant;
    const signed = await api.auth.signInWithPassword({ email: login.email, password: login.password }); ensure(!signed.error && signed.data.user?.id === login.userId, 'existing_real_auth_login_failed');
    const member = await api.from('users').select('id,company_id').eq('id', login.userId).single(); ensure(!member.error && member.data?.company_id === ids.companyId, 'existing_real_auth_company_mismatch');
    const result = await api.rpc('read_financial_reconciliation', { p_company: ids.companyId, p_as_of: report.preClose.businessDate }); ensure(!result.error && result.data, 'resume_reconciliation_read_failed');
    const reconciliation = result.data;
    ensure(['AR', 'AP', 'inventory', 'bank'].every(key => reconciliation[key]?.ready === true && Number(reconciliation[key].difference) === 0), 'resume_reconciliation_not_balanced');
    sealLoginFixture(sealedFile, { ...fixture, ids });
    const reopened = readSealedLoginFixture(sealedFile);
    ensure(reopened.companyId === fixture.companyId && ['admin', 'accountant', 'reviewer'].every(role => reopened.actors[role].userId === fixture.actors[role].userId && reopened.actors[role].password === fixture.actors[role].password) && reopened.ids.invoiceId === ids.invoiceId, 'atomic_reseal_roundtrip_failed');
    const at = new Date().toISOString();
    report.failureHistory = [...(report.failureHistory || []), { failure: report.failure, stage: report.checks.at(-1).name, originalFinishedAt: report.finishedAt, recoveredAt: at, method: 'independent_readonly_evidence_and_atomic_dpapi_reseal', credentialsReset: false, companyOrFinancialWrites: false }];
    report.checks.at(-1).status = 'passed'; report.checks.at(-1).recoveredByResumeAt = at;
    report.checks.push({ name: 'resume_verified_existing_gotrue_credentials_and_atomic_sealed_roundtrip', status: 'passed', at, financialWrites: false });
    report.preClose = { ...report.preClose, ...verified, reconciliation };
    report.passed = true; report.resumedAt = at; report.finishedAt = at; delete report.failure;
    const temporary = reportFile + '.' + randomUUID() + '.tmp'; await writeFile(temporary, JSON.stringify(report, null, 2) + '\n'); await rename(temporary, reportFile);
    return { report, reportFile };
  } finally { api.auth.stopAutoRefresh(); }
}

export async function runAcceptance(config) {
  validateRuntime(config);
  verifyLocalMarker();
  ensure(process.platform === 'win32', 'windows_dpapi_required_before_mutations');
  const directory = resolve(root, '.tmp/infrastructure');
  await mkdir(directory, { recursive: true });
  const preflightDirectory = resolve(directory, 'dpapi-preflight');
  await mkdir(preflightDirectory, { recursive: true });
  const preflightPath = resolve(preflightDirectory, 'local-financial-login.private.dpapi');
  const preflight = { projectId: PROJECT, apiUrl: ORIGIN, companyId: '11111111-1111-4111-8111-111111111111', syntheticOnly: true };
  sealLoginFixture(preflightPath, preflight);
  ensure(readSealedLoginFixture(preflightPath).companyId === preflight.companyId, 'dpapi_preflight_roundtrip_failed');
  const reportFile = resolve(directory, 'local-financial-report.json');
  const sealedFile = resolve(directory, 'local-financial-login.private.dpapi');
  const { createClient } = await import('@supabase/supabase-js');
  const clients = [];
  const client = (key) => {
    const api = createClient(ORIGIN, key, {
      global: { fetch: localOnlyFetch },
      auth: { persistSession: false, detectSessionInUrl: false, autoRefreshToken: true },
    });
    clients.push(api);
    return api;
  };
  const service = client(config.serviceRoleKey);
  const report = {
    format: 'erpx_actual_local_financial_acceptance_v1',
    projectId: PROJECT,
    startedAt: new Date().toISOString(),
    passed: false,
    realGoTrue: true,
    manuallyMintedTokens: false,
    financialSqlWrites: false,
    hostedRequests: 0,
    externalProviderRequests: 0,
    annualCloseDeferred: true,
    checks: [],
    ids: {},
    limitations: [
      'Synthetic local accounting assumptions remain pending accountant review.',
      'Annual close is deliberately deferred until browser and recovery evidence is captured.',
      'Fixtures remain only in the owned disposable local project.',
    ],
  };
  const runId = randomUUID();
  const actors = {},
    logins = {};
  let company;
  const ok = (result, code) => {
    ensure(!result.error && result.data != null, code);
    return result.data;
  };
  const stage = async (name, work) => {
    const entry = { name, status: 'running' };
    report.checks.push(entry);
    try {
      await work();
      entry.status = 'passed';
      console.log('PASS ' + name);
    } catch (error) {
      entry.status = 'failed';
      throw error;
    }
  };
  const rpc = async (who, name, args) =>
    ok(await actors[who].rpc(name, args), 'rpc_' + name + '_failed');
  const withCompany = (args) => ({ ...args, p_company: company });
  const fixtureInsert = async (table, row) =>
    ok(
      await service.from(table).insert(row).select('*').single(),
      'synthetic_' + table + '_fixture_failed',
    );
  const read = async (sql) => JSON.parse(independentSql(sql));
  const id = (value) => {
    ensure(uuid.test(value), 'server_identity_invalid');
    return value;
  };
  try {
    await stage('actual_gotrue_admin_create_and_password_sessions', async () => {
      for (const role of ['admin', 'accountant', 'reviewer']) {
        const email = `local.${runId}.${role}@erpx-ai.com`,
          password = randomBytes(32).toString('base64url');
        const user = ok(
          await service.auth.admin.createUser({ email, password, email_confirm: true }),
          'real_auth_user_creation_failed',
        ).user;
        const api = client(config.anonKey);
        const signed = ok(
          await api.auth.signInWithPassword({ email, password }),
          'real_auth_password_login_failed',
        );
        ensure(
          signed.user?.id === user?.id && signed.session?.access_token,
          'real_auth_identity_mismatch',
        );
        actors[role] = api;
        logins[role] = { userId: id(user.id), email, password };
        api.auth.startAutoRefresh();
      }
    });
    await stage('synthetic_company_master_fixtures_and_verified_roles', async () => {
      const registration = await rpc('admin', 'register_company_account', {
        p_company_name: 'LOCAL FINANCIAL ACCEPTANCE ' + runId,
        p_legal_name: '',
        p_tax_id: '',
        p_vat_number: '',
        p_business_sector: 'Synthetic local financial acceptance',
        p_company_size: 'test',
        p_country: 'SA',
        p_city: 'Local',
        p_address: '',
        p_website: '',
        p_branch_name: 'Synthetic branch',
        p_branch_code: 'LOCAL',
        p_subscription_plan: 'trial',
        p_billing_cycle: 'trial',
        p_max_branches: 2,
        p_max_users: 10,
        p_modules: ['finance', 'inventory', 'sales'],
        p_full_name: 'Synthetic Financial Admin',
        p_job_title: '',
        p_mobile_number: '',
      });
      ensure(
        registration.success === true && registration.user_id === logins.admin.userId,
        'native_company_registration_failed',
      );
      company = id(registration.company_id);
      report.ids.companyId = company;
      for (const [label, roleName, permissions] of [
        ['admin', 'admin', { all: true }],
        [
          'accountant',
          'accountant',
          { finance: true, inventory: true, documents: true, 'finance.periods': true },
        ],
        ['reviewer', 'manager', { all: true }],
      ]) {
        let role = ok(await service.from('roles').select('*').eq('company_id', company).eq('name', roleName), 'synthetic_role_lookup_failed')[0];
        if (!role) role = await fixtureInsert('roles', { company_id: company, name: roleName, permissions, status: 'active' });
        else {
          ensure(role.company_id === company && role.name === roleName && uuid.test(role.id), 'synthetic_role_scope_mismatch');
          role = ok(await service.from('roles').update({ permissions: { ...(role.permissions || {}), ...permissions }, status: 'active' }).eq('company_id', company).eq('id', role.id).select('*').single(), 'synthetic_role_grants_failed');
        }
        ensure(Object.keys(permissions).every(key => role.permissions?.[key] === true), 'synthetic_role_permission_mismatch');
        const row = {
          company_id: company,
          branch_id: null,
          role_id: role.id,
          email: logins[label].email,
          first_name: 'Synthetic',
          last_name: roleName,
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
            'synthetic_admin_membership_failed',
          );
        else await fixtureInsert('users', { id: logins[label].userId, ...row });
        const actualRoles = await rpc(label, 'get_user_roles', { p_user_id: logins[label].userId });
        ensure(
          actualRoles.length === 1 && actualRoles[0].role_name === roleName,
          'verified_primary_role_mismatch',
        );
      }
      report.ids.actors = Object.fromEntries(
        Object.entries(logins).map(([key, value]) => [key, value.userId]),
      );
    });
    let warehouse, product, serviceProduct, customer, supplier, bank;
    const accounts = {};
    const today = independentSql('SELECT current_date::text');
    ensure(/^\d{4}-\d{2}-\d{2}$/.test(today), 'database_business_date_invalid');
    await stage('explicit_custom_accounts_policy_and_branchless_catalog', async () => {
      warehouse = id(
        (
          await fixtureInsert('warehouses', {
            company_id: company,
            name: 'Synthetic company-wide warehouse',
            code: 'FINLOCAL',
            branch_id: null,
            is_active: true,
          })
        ).id,
      );
      product = id(
        (
          await fixtureInsert('products', {
            company_id: company,
            sku: 'FIN-STOCK',
            product_name: 'Synthetic stock item',
            unit_price: 300,
            cost_price: 200,
            vat_rate: 15,
            is_active: true,
          })
        ).id,
      );
      serviceProduct = id(
        (
          await fixtureInsert('products', {
            company_id: company,
            sku: 'FIN-SERVICE',
            product_name: 'Synthetic service',
            unit_price: 100,
            cost_price: 0,
            vat_rate: 15,
            product_type: 'SERVICE',
            track_inventory: false,
            is_active: true,
          })
        ).id,
      );
      customer = id(
        (
          await fixtureInsert('customers', {
            company_id: company,
            customer_code: 'FIN-CUSTOMER',
            company_name: 'Synthetic financial customer',
          })
        ).id,
      );
      supplier = id(
        (
          await fixtureInsert('suppliers', {
            company_id: company,
            supplier_code: 'FIN-SUPPLIER',
            company_name: 'Synthetic financial supplier',
          })
        ).id,
      );
      const types = {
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
      for (const [key, type] of Object.entries(types)) {
        accounts[key] = await rpc('admin', 'save_financial_account', {
          p_company_id: company,
          p_id: null,
          p_code: 'LOCAL-' + key.toUpperCase(),
          p_name: 'Synthetic ' + key,
          p_type: type,
          p_active: true,
          p_name_ar: null,
          p_parent: null,
          p_posting: true,
        });
        id(accounts[key].id);
        if (key !== 'bank')
          await rpc(
            'admin',
            'configure_financial_mapping',
            withCompany({
              p_key: key,
              p_account: accounts[key].id,
              p_reason:
                'Synthetic local supplied assumptions; production accountant approval pending',
            }),
          );
      }
      await rpc(
        'admin',
        'configure_financial_policy',
        withCompany({
          p_policy: {
            currency_code: 'SAR',
            inventory_system: 'perpetual',
            recoverable_input_vat: true,
            aging_buckets: [30, 60, 90],
          },
          p_reason: 'Explicit synthetic local acceptance assumptions only',
        }),
      );
      bank = await rpc(
        'admin',
        'save_bank_account',
        withCompany({
          p_id: null,
          p_branch: null,
          p_name: 'Synthetic SAR bank',
          p_account: accounts.bank.id,
          p_currency: 'SAR',
        }),
      );
      id(bank.id);
      const workspace = await rpc('accountant', 'financial_workspace', withCompany({}));
      ensure(
        workspace.policy?.review_status === 'pending_accountant_review',
        'accountant_policy_signoff_must_not_be_fabricated',
      );
      report.ids = {
        ...report.ids,
        warehouseId: warehouse,
        productId: product,
        serviceProductId: serviceProduct,
        customerId: customer,
        supplierId: supplier,
        bankAccountId: bank.id,
        accounts: Object.fromEntries(
          Object.entries(accounts).map(([key, value]) => [key, value.id]),
        ),
      };
      sealLoginFixture(sealedFile, {
        format: 'erpx_local_financial_login_v1',
        projectId: PROJECT,
        apiUrl: ORIGIN,
        appUrl: config.appUrl,
        syntheticOnly: true,
        runId,
        companyId: company,
        ids: report.ids,
        actors: logins,
      });
      report.sealedLoginFixture = sealedFile;
    });
    let opening, invoice, bill, payment, bankStatement;
    await stage('opening_capital_10000_separate_approval_and_idempotent_post', async () => {
      opening = await rpc(
        'accountant',
        'prepare_opening_journal',
        withCompany({
          p_date: today,
          p_request: randomUUID(),
          p_lines: [
            { account_id: accounts.bank.id, debit: 10000, credit: 0 },
            { account_id: accounts.capital.id, debit: 0, credit: 10000 },
          ],
        }),
      );
      const self = await actors.accountant.rpc(
        'approve_opening_journal',
        withCompany({
          p_record: opening.id,
          p_expected_version: opening.version,
          p_reason: 'Self review must fail',
        }),
      );
      ensure(self.error?.code === '42501', 'opening_self_approval_not_denied');
      opening = await rpc(
        'admin',
        'approve_opening_journal',
        withCompany({
          p_record: opening.id,
          p_expected_version: opening.version,
          p_reason: 'Independent synthetic opening review',
        }),
      );
      const args = withCompany({
        p_record: opening.id,
        p_expected_version: opening.version,
        p_request: randomUUID(),
      });
      const posted = await rpc('accountant', 'post_opening_journal', args),
        replay = await rpc('accountant', 'post_opening_journal', args);
      ensure(posted.id === replay.id && posted.status === 'posted', 'opening_idempotency_failed');
      opening = posted;
    });
    await stage('native_credit_service_invoice_1150_posted_once', async () => {
      const draft = await rpc('accountant', 'save_invoice_draft', {
        p_company_id: company,
        p_customer_id: customer,
        p_items: [{ product_id: serviceProduct, quantity: 10, discount_percentage: 0 }],
        p_due_date: today,
        p_notes: 'Synthetic local acceptance',
        p_request_id: randomUUID(),
      });
      invoice = await rpc('accountant', 'issue_invoice', { p_invoice_id: draft.invoice_id });
      ensure(Number(invoice.total_amount) === 1150, 'native_invoice_total_mismatch');
      id(invoice.id);
    });
    await stage('actual_customer_receipts_400_and_750_concurrent_and_replay_safe', async () => {
      for (const amount of [400, 750]) {
        const args = withCompany({
          p_customer: customer,
          p_bank_account: bank.id,
          p_amount: amount,
          p_date: today,
          p_allocations: [{ invoice_id: invoice.id, amount }],
          p_reference: 'LOCAL-RECEIPT-' + amount,
          p_request: randomUUID(),
        });
        const [first, second] = await Promise.all([
          rpc('accountant', 'record_customer_receipt', args),
          rpc('accountant', 'record_customer_receipt', args),
        ]);
        ensure(
          first.id === second.id &&
            (await rpc('accountant', 'record_customer_receipt', args)).id === first.id,
          'customer_receipt_idempotency_failed',
        );
      }
      const values = await read(
        `SELECT json_build_object('due',amount_due,'status',status) FROM public.invoices WHERE id='${invoice.id}'::uuid`,
      );
      ensure(Number(values.due) === 0 && values.status === 'paid', 'native_receivable_not_settled');
    });
    await stage('supplier_inventory_bill_2300_native_stock_and_journal_once', async () => {
      bill = await rpc(
        'accountant',
        'save_supplier_bill',
        withCompany({
          p_id: null,
          p_expected_version: null,
          p_document: {
            branch_id: null,
            supplier_id: supplier,
            invoice_number: 'LOCAL-BILL-1',
            invoice_date: today,
            due_date: today,
            lines: [
              {
                product_id: product,
                warehouse_id: warehouse,
                quantity: 10,
                unit_cost: 200,
                vat_rate: 15,
              },
            ],
          },
        }),
      );
      ensure(
        Number(bill.net_amount) === 2000 &&
          Number(bill.vat_amount) === 300 &&
          Number(bill.total_amount) === 2300,
        'supplier_server_totals_mismatch',
      );
      bill = await rpc(
        'accountant',
        'transition_supplier_bill',
        withCompany({
          p_bill: bill.id,
          p_expected_version: bill.version,
          p_target: 'submitted',
          p_request: randomUUID(),
        }),
      );
      bill = await rpc(
        'admin',
        'transition_supplier_bill',
        withCompany({
          p_bill: bill.id,
          p_expected_version: bill.version,
          p_target: 'approved',
          p_request: randomUUID(),
        }),
      );
      const args = withCompany({
        p_bill: bill.id,
        p_expected_version: bill.version,
        p_target: 'posted',
        p_request: randomUUID(),
      });
      bill = await rpc('accountant', 'transition_supplier_bill', args);
      ensure(
        (await rpc('accountant', 'transition_supplier_bill', args)).id === bill.id,
        'supplier_post_idempotency_failed',
      );
    });
    await stage('actual_supplier_payment_1000_segregated_and_replay_safe', async () => {
      const args = withCompany({
        p_supplier: supplier,
        p_bank_account: bank.id,
        p_amount: 1000,
        p_date: today,
        p_allocations: [{ bill_id: bill.id, amount: 1000 }],
        p_reference: 'LOCAL-AP-PAYMENT',
        p_request: randomUUID(),
      });
      const denied = await actors.admin.rpc('record_supplier_payment', args);
      ensure(denied.error?.code === '42501', 'supplier_approver_self_payment_not_denied');
      const [first, second] = await Promise.all([
        rpc('accountant', 'record_supplier_payment', args),
        rpc('accountant', 'record_supplier_payment', args),
      ]);
      ensure(
        first.id === second.id &&
          (await rpc('accountant', 'record_supplier_payment', args)).id === first.id,
        'supplier_payment_idempotency_failed',
      );
      payment = first;
      const statement = await rpc(
        'accountant',
        'supplier_statement',
        withCompany({ p_supplier: supplier, p_as_of: today }),
      );
      ensure(Number(statement.balance) === 1300, 'supplier_statement_balance_mismatch');
    });
    await stage('bank_import_fee_25_actual_journal_and_matching_approval', async () => {
      const rows = [
        ['CAPITAL', 10000],
        ['RECEIPT-400', 400],
        ['RECEIPT-750', 750],
        ['SUPPLIER', -1000],
        ['FEE', -25],
      ].map(([external_id, amount]) => ({
        external_id,
        amount,
        booked_on: today,
        description: 'Synthetic local bank ' + external_id,
      }));
      const args = withCompany({
        p_bank_account: bank.id,
        p_start: today,
        p_end: today,
        p_opening: 0,
        p_closing: 10125,
        p_rows: rows,
        p_request: randomUUID(),
      });
      bankStatement = await rpc('accountant', 'import_bank_statement', args);
      ensure(
        (await rpc('accountant', 'import_bank_statement', args)).id === bankStatement.id,
        'bank_import_idempotency_failed',
      );
      let workspace = await rpc('accountant', 'financial_workspace', withCompany({}));
      const feeLine = workspace.statement_lines.find(
        (row) => row.statement_id === bankStatement.id && row.external_id === 'FEE',
      );
      ensure(feeLine, 'imported_fee_line_missing');
      const feeArgs = withCompany({ p_line: feeLine.id, p_request: randomUUID() });
      const fee = await rpc('accountant', 'post_bank_fee', feeArgs),
        feeReplay = await rpc('accountant', 'post_bank_fee', feeArgs);
      ensure(
        fee.journal_id === feeReplay.journal_id &&
          Number(fee.amount) === 25 &&
          Number(fee.vat_amount) === 0,
        'bank_fee_idempotency_or_tax_mismatch',
      );
      workspace = await rpc('accountant', 'financial_workspace', withCompany({}));
      for (const line of workspace.statement_lines.filter(
        (row) => row.statement_id === bankStatement.id && row.external_id !== 'FEE',
      )) {
        const movement = workspace.bank_journal_lines.find(
          (row) =>
            row.account_id === accounts.bank.id && Number(row.amount) === Number(line.amount),
        );
        ensure(movement, 'actual_bank_journal_line_missing');
        const matchArgs = withCompany({
          p_line: line.id,
          p_allocations: [{ journal_line_id: movement.id, amount: line.amount }],
          p_request: randomUUID(),
        });
        await rpc('accountant', 'match_bank_statement_line', matchArgs);
        await rpc('accountant', 'match_bank_statement_line', matchArgs);
      }
      await rpc(
        'admin',
        'approve_bank_reconciliation',
        withCompany({
          p_statement: bankStatement.id,
          p_reason: 'Independent synthetic local bank review',
        }),
      );
    });
    await stage(
      'independent_docker_sql_balances_trial_balance_and_subledger_evidence',
      async () => {
        const evidence = await read(
          `SELECT json_build_object('balances',(SELECT jsonb_object_agg(x.id,x.balance) FROM (SELECT a.id,coalesce(sum(l.debit_amount-l.credit_amount) FILTER (WHERE j.status='posted'),0) balance FROM public.chart_of_accounts a LEFT JOIN public.journal_entry_lines l ON l.account_id=a.id LEFT JOIN public.journal_entries j ON j.id=l.journal_entry_id WHERE a.company_id='${company}'::uuid GROUP BY a.id) x),'journals',(SELECT count(*) FROM public.journal_entries WHERE company_id='${company}'::uuid AND status='posted'),'inventory_quantity',(SELECT coalesce(sum(i.quantity_available),0) FROM public.inventory i JOIN public.products p ON p.id=i.product_id JOIN public.warehouses w ON w.id=i.warehouse_id WHERE p.company_id='${company}'::uuid AND w.company_id='${company}'::uuid AND i.product_id='${product}'::uuid AND i.warehouse_id='${warehouse}'::uuid),'stock_receipts',(SELECT count(*) FROM public.inventory_movements WHERE reference_id='${bill.id}'::uuid),'invoice_due',(SELECT amount_due FROM public.invoices WHERE id='${invoice.id}'::uuid),'statement_status',(SELECT status FROM public.bank_statements WHERE id='${bankStatement.id}'::uuid))`,
        );
        const expected = {
          bank: 10125,
          receivables: 0,
          payables: -1300,
          inventory: 2000,
          input_vat: 300,
          output_vat: -150,
          revenue: -1000,
          bank_fees: 25,
          capital: -10000,
          retained_earnings: 0,
          customer_advances: 0,
        };
        const actual = Object.fromEntries(
          Object.entries(accounts).map(([key, account]) => [
            key,
            Number(evidence.balances[account.id]),
          ]),
        );
        ensure(
          Object.entries(expected).every(([key, value]) => actual[key] === value),
          'independent_ledger_balance_mismatch',
        );
        const debit = Object.values(evidence.balances)
            .map(Number)
            .filter((value) => value > 0)
            .reduce((sum, value) => sum + value, 0),
          credit = -Object.values(evidence.balances)
            .map(Number)
            .filter((value) => value < 0)
            .reduce((sum, value) => sum + value, 0);
        ensure(
          debit === 12450 && credit === 12450 && Number(evidence.journals) === 7,
          'independent_trial_balance_or_post_count_mismatch',
        );
        ensure(
          Number(evidence.inventory_quantity) === 10 &&
            Number(evidence.stock_receipts) === 1 &&
            Number(evidence.invoice_due) === 0 &&
            evidence.statement_status === 'approved',
          'independent_subledger_evidence_mismatch',
        );
        const reconciliation = await rpc(
          'accountant',
          'read_financial_reconciliation',
          withCompany({ p_as_of: today }),
        );
        ensure(
          ['AR', 'AP', 'inventory', 'bank'].every(
            (key) =>
              reconciliation[key].ready === true && Number(reconciliation[key].difference) === 0,
          ),
          'actual_reconciliation_not_balanced',
        );
        report.preClose = {
          businessDate: today,
          balances: actual,
          trialBalance: { debit, credit },
          postedJournalCount: Number(evidence.journals),
          inventoryQuantity: Number(evidence.inventory_quantity),
          stockReceiptCount: Number(evidence.stock_receipts),
          invoiceDue: Number(evidence.invoice_due),
          statementStatus: evidence.statement_status,
          reconciliation,
        };
        report.ids = {
          ...report.ids,
          openingId: opening.id,
          invoiceId: invoice.id,
          supplierBillId: bill.id,
          supplierPaymentId: payment.id,
          statementId: bankStatement.id,
        };
        sealLoginFixture(sealedFile, {
          format: 'erpx_local_financial_login_v1',
          projectId: PROJECT,
          apiUrl: ORIGIN,
          appUrl: config.appUrl,
          syntheticOnly: true,
          runId,
          companyId: company,
          ids: report.ids,
          actors: logins,
        });
      },
    );
    report.passed = true;
  } catch (error) {
    report.failure =
      error instanceof AcceptanceError
        ? error.message
        : 'local_financial_acceptance_failed_details_withheld';
  } finally {
    for (const api of clients) api.auth.stopAutoRefresh();
    report.finishedAt = new Date().toISOString();
    await writeFile(reportFile, JSON.stringify(report, null, 2) + '\n');
  }
  return { report, reportFile };
}
export async function main(args = process.argv.slice(2)) {
  if (!args.length || (args.length === 1 && args[0] === '--plan')) {
    console.log(
      JSON.stringify({
        mode: 'offline_plan',
        projectId: PROJECT,
        apiOrigin: ORIGIN,
        requiresDockerLabelAndSyntheticMarker: true,
        actualGoTrue: true,
        manuallyMintedTokens: false,
        financialSqlWrites: false,
        hostedRequests: false,
        configRead: false,
        writesPerformed: false,
        credentials: 'Windows DPAPI CurrentUser + owner/SYSTEM ACL, never plaintext disk',
        annualClose: 'deferred_until_browser_and_recovery',
      }),
    );
    return;
  }
  if (args.length === 3 && args[0] === '--resume-evidence' && args[1] === '--config') {
    const result = await resumeEvidence(await loadRuntime(resolve(args[2])));
    console.log(JSON.stringify({ passed: result.report.passed, resumedEvidence: true, financialWrites: false, credentialsReset: false, report: result.reportFile, sealedLoginFixture: result.report.sealedLoginFixture }));
    return;
  }
  ensure(
    (args.length === 3 || (args.length === 4 && args[3] === '--close-later')) &&
      args[0] === '--run' &&
      args[1] === '--config',
    'use_plan_or_explicit_run_config',
  );
  const result = await runAcceptance(await loadRuntime(resolve(args[2])));
  console.log(
    JSON.stringify({
      passed: result.report.passed,
      checks: result.report.checks.filter((row) => row.status === 'passed').length,
      report: result.reportFile,
      ...(result.report.sealedLoginFixture
        ? { sealedLoginFixture: result.report.sealedLoginFixture }
        : {}),
      ...(result.report.failure ? { failure: result.report.failure } : {}),
    }),
  );
  if (!result.report.passed) process.exitCode = 1;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch((error) => {
    console.error(
      JSON.stringify({
        passed: false,
        failure:
          error instanceof AcceptanceError
            ? error.message
            : 'local_financial_acceptance_failed_details_withheld',
      }),
    );
    process.exitCode = 1;
  });
