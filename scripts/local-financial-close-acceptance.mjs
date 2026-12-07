/** Prepared-only annual close acceptance. Default is an offline plan.
 * Actual execution requires the pinned local stack, sealed existing fixture,
 * passed financial/browser/recovery reports and explicit --run --config.
 * All financial writes are authenticated business RPCs; Docker SQL is read-only.
 */
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, lstat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PROJECT,
  ORIGIN,
  validateRuntime,
  verifyLocalMarker,
  localOnlyFetch,
  independentSql,
  readSealedLoginFixture,
} from './local-financial-acceptance.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const directory = resolve(root, '.tmp/infrastructure');
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const iso = /^\d{4}-\d{2}-\d{2}$/;
const accountKeys = [
  'bank',
  'receivables',
  'payables',
  'inventory',
  'input_vat',
  'output_vat',
  'revenue',
  'bank_fees',
  'capital',
  'retained_earnings',
  'customer_advances',
];
const expectedPreClose = {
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
class CloseAcceptanceError extends Error {}
const ensure = (condition, code) => {
  if (!condition) throw new CloseAcceptanceError(code);
};
const identity = (value) => {
  ensure(uuid.test(value), 'fixture_identity_invalid');
  return value;
};

export function validateCloseFixture(fixture) {
  ensure(
    fixture?.format === 'erpx_local_financial_login_v1' &&
      fixture.projectId === PROJECT &&
      fixture.apiUrl === ORIGIN &&
      fixture.appUrl === 'http://127.0.0.1:5373' &&
      fixture.syntheticOnly === true,
    'pinned_sealed_fixture_required',
  );
  identity(fixture.companyId);
  identity(fixture.runId);
  const users = ['admin', 'accountant', 'reviewer'].map((role) => {
    const actor = fixture.actors?.[role];
    identity(actor?.userId);
    ensure(
      typeof actor.email === 'string' &&
        actor.email.endsWith('@erpx-ai.com') &&
        typeof actor.password === 'string' &&
        actor.password.length >= 32,
      'sealed_actor_credentials_required',
    );
    ensure(fixture.ids?.actors?.[role] === actor.userId, 'sealed_actor_identity_mismatch');
    return actor.userId;
  });
  ensure(new Set(users).size === 3, 'distinct_financial_actors_required');
  for (const key of [
    'warehouseId',
    'productId',
    'invoiceId',
    'bankAccountId',
    'statementId',
    'openingId',
    'supplierBillId',
    'supplierPaymentId',
  ])
    identity(fixture.ids?.[key]);
  for (const key of accountKeys)
    identity(fixture.ids?.accounts?.[key]?.id || fixture.ids?.accounts?.[key]);
  return fixture;
}
const reportCompany = (report) => report?.companyId || report?.ids?.companyId;
export function validateClosePrerequisites(
  financial,
  browser,
  recovery,
  fixture,
  recoveryApplication,
) {
  validateCloseFixture(fixture);
  ensure(
    financial?.passed === true &&
      financial.projectId === PROJECT &&
      financial.format === 'erpx_actual_local_financial_acceptance_v1' &&
      reportCompany(financial) === fixture.companyId,
    'passed_matching_financial_report_required',
  );
  ensure(
    browser?.passed === true &&
      browser.projectId === PROJECT &&
      (reportCompany(browser) === fixture.companyId ||
        (browser.sourceCompanyId === fixture.companyId &&
          browser.sourceScenarioUnchanged === true)),
    'passed_matching_browser_report_required',
  );
  ensure(
    recovery?.passed === true &&
      recovery.sourceProject === PROJECT &&
      recovery.targetProject === 'erpx-ai-sprint2b-dr-20261205',
    'passed_matching_recovery_report_required',
  );
  ensure(
    recoveryApplication?.passed === true &&
      recoveryApplication.format === 'erpx_local_recovery_application_v1' &&
      recoveryApplication.sourceProject === PROJECT &&
      recoveryApplication.targetProject === 'erpx-ai-sprint2b-dr-20261205' &&
      recoveryApplication.companyId === fixture.companyId &&
      recoveryApplication.fixtureRunId === fixture.runId,
    'passed_matching_restored_application_report_required',
  );
  ensure(
    financial.annualCloseDeferred === true && iso.test(financial.preClose?.businessDate),
    'preserved_preclose_evidence_required',
  );
  ensure(
    financial.preClose.postedJournalCount === 7 &&
      financial.preClose.trialBalance?.debit === 12450 &&
      financial.preClose.trialBalance?.credit === 12450,
    'original_seven_transaction_proof_required',
  );
  ensure(
    accountKeys.every(
      (key) => Number(financial.preClose.balances?.[key]) === expectedPreClose[key],
    ),
    'original_preclose_balances_required',
  );
  ensure(
    ['AR', 'AP', 'inventory', 'bank'].every(
      (key) =>
        financial.preClose.reconciliation?.[key]?.ready === true &&
        Number(financial.preClose.reconciliation[key].difference) === 0,
    ),
    'original_reconciliation_proof_required',
  );
  return financial.preClose;
}
export function verifyClosingSnapshot(snapshot, before) {
  ensure(
    snapshot.sourceHash === before.sourceHash && snapshot.sourceJournals === 7,
    'original_seven_transaction_sources_changed',
  );
  const expected = { ...before.balances, revenue: 0, bank_fees: 0, retained_earnings: -975 };
  ensure(
    accountKeys.every((key) => Number(snapshot.balances?.[key]) === Number(expected[key])),
    'annual_closing_account_balance_mismatch',
  );
  ensure(
    snapshot.totalJournals === 8 &&
      snapshot.closeJournals === 1 &&
      snapshot.closeAudit === 1 &&
      snapshot.periodLocked === true,
    'close_posting_lock_or_audit_not_unique',
  );
  ensure(
    snapshot.inventoryQuantity === 10 &&
      snapshot.invoiceDue === 0 &&
      snapshot.statementStatus === 'approved',
    'annual_close_changed_operational_sources',
  );
  ensure(
    snapshot.trialBalance?.debit === 12425 && snapshot.trialBalance?.credit === 12425,
    'post_close_full_company_trial_balance_mismatch',
  );
  return true;
}

export async function executeAnnualClose(rpc, fixture, report, persist) {
  const company = fixture.companyId;
  let close = await rpc('accountant', 'prepare_financial_year_close', {
    p_company: company,
    p_start: report.startsOn,
    p_end: report.endsOn,
    p_request: report.requests.prepare,
  });
  identity(close.id);
  ensure(close.created_by === fixture.actors.accountant.userId, 'close_creator_mismatch');
  ensure(!report.closeId || report.closeId === close.id, 'close_resume_identity_mismatch');
  report.closeId = close.id;
  await persist();
  if (close.status === 'draft' || close.status === 'approved') {
    const preview = await rpc('accountant', 'preview_financial_year_close', {
      p_company: company,
      p_close: close.id,
    });
    ensure(
      preview.pending === 0 && preview.imbalanced === 0 && Number(preview.period_result) === 975,
      'close_preview_not_ready',
    );
    ensure(
      ['AR', 'AP', 'inventory', 'bank'].every(
        (key) =>
          preview.reconciliation?.[key]?.ready === true &&
          Number(preview.reconciliation[key].difference) === 0,
      ),
      'close_preview_controls_not_reconciled',
    );
    if (close.status === 'draft')
      close = await rpc('reviewer', 'approve_financial_year_close', {
        p_company: company,
        p_close: close.id,
        p_version: close.version,
        p_reason:
          'Independent synthetic local annual closing review after browser and disaster recovery acceptance',
      });
    ensure(
      close.status === 'approved' && close.approved_by === fixture.actors.reviewer.userId,
      'close_independent_review_missing',
    );
    const reviewed = await rpc('accountant', 'preview_financial_year_close', {
      p_company: company,
      p_close: close.id,
    });
    ensure(reviewed.unchanged_since_review === true, 'close_changed_since_independent_review');
    report.approvedVersion = close.version;
    await persist();
  } else
    ensure(
      close.status === 'posted' && Number.isInteger(report.approvedVersion),
      'uncertain_close_requires_owned_checkpoint',
    );
  const args = {
    p_company: company,
    p_close: close.id,
    p_version: report.approvedVersion,
    p_request: report.requests.post,
  };
  const results = await Promise.all([
    rpc('admin', 'post_financial_year_close', args),
    rpc('admin', 'post_financial_year_close', args),
  ]);
  ensure(
    results.every(
      (result) =>
        result.id === close.id &&
        result.status === 'posted' &&
        result.journal_id === results[0].journal_id,
    ),
    'annual_close_replay_not_idempotent',
  );
  report.journalId = identity(results[0].journal_id);
  await persist();
  return results[0];
}

async function readJson(path) {
  const stat = await lstat(path);
  ensure(
    stat.isFile() && !stat.isSymbolicLink() && stat.size < 2_000_000,
    'unsafe_local_report_or_config',
  );
  return JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
}
function accountId(fixture, key) {
  const value = fixture.ids.accounts[key];
  return identity(value?.id || value);
}
function readSnapshot(fixture, closeId = null, excludeClosing = false) {
  const company = identity(fixture.companyId),
    ids = fixture.ids;
  const balances = accountKeys
    .map(
      (key) =>
        `'${key}',coalesce((SELECT sum(l.debit_amount-l.credit_amount) FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id WHERE j.company_id='${company}'::uuid AND j.status='posted' AND l.account_id='${accountId(fixture, key)}'::uuid${excludeClosing ? " AND j.entry_number NOT LIKE 'FYCLOSE-%'" : ''}),0)`,
    )
    .join(',');
  const closeScope = closeId ? `'${identity(closeId)}'::uuid` : 'NULL::uuid';
  const snapshot = JSON.parse(
    independentSql(
      `SELECT json_build_object('balances',json_build_object(${balances}),'sourceHash',(SELECT md5(coalesce(string_agg((to_jsonb(j)||jsonb_build_object('line',to_jsonb(l)))::text,',' ORDER BY j.id,l.id),'')) FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id WHERE j.company_id='${company}'::uuid AND j.status='posted' AND j.entry_number NOT LIKE 'FYCLOSE-%'),'sourceJournals',(SELECT count(*) FROM public.journal_entries WHERE company_id='${company}'::uuid AND status='posted' AND entry_number NOT LIKE 'FYCLOSE-%'),'totalJournals',(SELECT count(*) FROM public.journal_entries WHERE company_id='${company}'::uuid AND status='posted'),'closeJournals',(SELECT count(*) FROM public.journal_entries WHERE company_id='${company}'::uuid AND entry_number='FYCLOSE-'||${closeScope}::text),'closeAudit',(SELECT count(*) FROM public.audit_logs WHERE company_id='${company}'::uuid AND entity_type='financial_year_close' AND entity_id=${closeScope} AND action='financial_year_closed'),'periodLocked',(SELECT bool_and(p.locked) FROM public.financial_periods p JOIN public.financial_year_closes c ON c.company_id=p.company_id AND c.starts_on=p.starts_on AND c.ends_on=p.ends_on WHERE c.id=${closeScope}),'inventoryQuantity',(SELECT coalesce(sum(i.quantity_available),0) FROM public.inventory i JOIN public.products p ON p.id=i.product_id JOIN public.warehouses w ON w.id=i.warehouse_id WHERE p.company_id='${company}'::uuid AND w.company_id='${company}'::uuid AND i.product_id='${identity(ids.productId)}'::uuid AND i.warehouse_id='${identity(ids.warehouseId)}'::uuid),'invoiceDue',(SELECT amount_due FROM public.invoices WHERE id='${identity(ids.invoiceId)}'::uuid AND company_id='${company}'::uuid),'statementStatus',(SELECT status FROM public.bank_statements WHERE id='${identity(ids.statementId)}'::uuid AND company_id='${company}'::uuid))`,
    ),
  );
  snapshot.trialBalance = JSON.parse(
    independentSql(
      `SELECT json_build_object('debit',coalesce(sum(greatest(t.balance,0)),0),'credit',coalesce(sum(greatest(-t.balance,0)),0)) FROM(SELECT sum(l.debit_amount-l.credit_amount) balance FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id WHERE j.company_id='${company}'::uuid AND j.status='posted'${excludeClosing ? " AND j.entry_number NOT LIKE 'FYCLOSE-%'" : ''} GROUP BY l.account_id)t`,
    ),
  );
  return snapshot;
}

export async function runCloseAcceptance(config, fixture, prerequisites) {
  validateRuntime(config);
  validateCloseFixture(fixture);
  const baseline = validateClosePrerequisites(
    prerequisites.financial,
    prerequisites.browser,
    prerequisites.recovery,
    fixture,
    prerequisites.recoveryApplication,
  );
  verifyLocalMarker();
  const migrations = JSON.parse(
    independentSql(
      "SELECT json_build_object('count',count(*),'financial',count(*) FILTER(WHERE version IN('20261205010000','20261205010001','20261205010002','20261205010003','20261205010004','20261205010005','20261205010006'))) FROM supabase_migrations.schema_migrations",
    ),
  );
  ensure(
    migrations.count === 34 && migrations.financial === 7,
    'reviewed_34_migration_local_baseline_required',
  );
  const membership = JSON.parse(
    independentSql(
      `SELECT json_build_object('company',(SELECT count(*) FROM public.companies WHERE id='${fixture.companyId}'::uuid AND name='LOCAL FINANCIAL ACCEPTANCE ${fixture.runId}' AND onboarding_owner_id='${fixture.actors.admin.userId}'::uuid AND status='active'),'actors',(SELECT count(*) FROM public.users u JOIN public.roles r ON r.id=u.role_id WHERE u.company_id='${fixture.companyId}'::uuid AND u.branch_id IS NULL AND u.status='active' AND ((u.id='${fixture.actors.admin.userId}'::uuid AND r.name='admin' AND r.permissions->>'all'='true') OR(u.id='${fixture.actors.accountant.userId}'::uuid AND r.name='accountant') OR(u.id='${fixture.actors.reviewer.userId}'::uuid AND r.name='manager'))))`,
    ),
  );
  ensure(
    membership.company === 1 && membership.actors === 3,
    'dedicated_fixture_trusted_companywide_actors_required',
  );
  const dates = JSON.parse(
    independentSql(
      `SELECT json_build_object('start',(DATE '${baseline.businessDate}'-interval '1 year'+interval '1 day')::date,'end',DATE '${baseline.businessDate}','valid',DATE '${baseline.businessDate}'<=current_date)`,
    ),
  );
  ensure(
    dates.valid === true && iso.test(dates.start) && iso.test(dates.end),
    'reviewed_fiscal_year_dates_required',
  );
  const reportFile = resolve(directory, 'local-financial-close-report.json');
  let report;
  try {
    report = await readJson(reportFile);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (report)
    ensure(
      report.format === 'erpx_actual_local_financial_close_v1' &&
        report.projectId === PROJECT &&
        report.companyId === fixture.companyId &&
        report.fixtureRunId === fixture.runId &&
        uuid.test(report.requests?.prepare) &&
        uuid.test(report.requests?.post) &&
        report.startsOn === dates.start &&
        report.endsOn === dates.end,
      'refuse_other_or_invalid_close_checkpoint',
    );
  else
    report = {
      format: 'erpx_actual_local_financial_close_v1',
      projectId: PROJECT,
      companyId: fixture.companyId,
      fixtureRunId: fixture.runId,
      startedAt: new Date().toISOString(),
      startsOn: dates.start,
      endsOn: dates.end,
      requests: { prepare: randomUUID(), post: randomUUID() },
      passed: false,
      realGoTrue: true,
      manuallyMintedTokens: false,
      financialSqlWrites: false,
      serviceRoleBusinessWrites: false,
      hostedRequests: 0,
      externalProviderRequests: 0,
    };
  const persist = () => writeFile(reportFile, JSON.stringify(report, null, 2) + '\n');
  const before = readSnapshot(fixture, null, true);
  ensure(
    before.sourceJournals === 7 &&
      before.trialBalance.debit === 12450 &&
      before.trialBalance.credit === 12450 &&
      accountKeys.every((key) => Number(before.balances[key]) === Number(baseline.balances[key])),
    'original_preclose_snapshot_changed',
  );
  ensure(
    !report.before || report.before.sourceHash === before.sourceHash,
    'original_posting_sources_changed_since_checkpoint',
  );
  report.before = before;
  await persist();
  const { createClient } = await import('@supabase/supabase-js');
  const clients = {};
  try {
    for (const role of ['admin', 'accountant', 'reviewer']) {
      const api = createClient(ORIGIN, config.anonKey, {
        global: { fetch: localOnlyFetch },
        auth: { persistSession: false, detectSessionInUrl: false, autoRefreshToken: true },
      });
      clients[role] = api;
      const actor = fixture.actors[role];
      const signed = await api.auth.signInWithPassword({
        email: actor.email,
        password: actor.password,
      });
      ensure(
        !signed.error && signed.data.user?.id === actor.userId && signed.data.session?.access_token,
        'actual_gotrue_login_failed',
      );
      const profile = await api
        .from('users')
        .select('id,company_id,branch_id,status')
        .eq('id', actor.userId)
        .single();
      ensure(
        !profile.error &&
          profile.data?.company_id === fixture.companyId &&
          profile.data.branch_id === null &&
          profile.data.status === 'active',
        'trusted_authenticated_profile_mismatch',
      );
    }
    const rpc = async (role, name, args) => {
      verifyLocalMarker();
      const response = await clients[role].rpc(name, args);
      ensure(!response.error && response.data != null, 'native_' + name + '_failed');
      return response.data;
    };
    const close = await executeAnnualClose(rpc, fixture, report, persist);
    verifyLocalMarker();
    const after = readSnapshot(fixture, close.id, false);
    verifyClosingSnapshot(after, before);
    const reconciliation = await rpc('accountant', 'read_financial_reconciliation', {
      p_company: fixture.companyId,
      p_as_of: report.endsOn,
    });
    ensure(
      ['AR', 'AP', 'inventory', 'bank'].every(
        (key) => reconciliation[key].ready === true && Number(reconciliation[key].difference) === 0,
      ),
      'post_close_reconciliation_changed',
    );
    report.after = after;
    report.reconciliation = reconciliation;
    report.retainedEarningsCredit = 975;
    report.originalPreCloseEvidencePreserved = true;
    report.passed = true;
  } catch (error) {
    report.failure =
      error instanceof CloseAcceptanceError
        ? error.message
        : 'local_annual_close_failed_details_withheld';
    report.passed = false;
  } finally {
    for (const api of Object.values(clients)) {
      api.auth.stopAutoRefresh();
      try {
        await api.auth.signOut({ scope: 'local' });
      } catch {
        /* Session cleanup is local-only and does not alter financial proof. */
      }
    }
    report.finishedAt = new Date().toISOString();
    await persist();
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
        configRead: false,
        writesPerformed: false,
        actualGoTrue: true,
        manuallyMintedTokens: false,
        financialSqlWrites: false,
        hostedRequests: false,
        requires: [
          'passed_financial_report',
          'passed_matching_browser_report',
          'passed_recovery_report',
          'passed_matching_restored_auth_storage_application_report',
          'sealed_existing_fixture',
          'owned_docker_label_and_synthetic_marker',
          'reviewed_34_migrations',
        ],
        actions: [
          'prepare_by_accountant',
          'approve_by_separate_reviewer',
          'post_by_admin',
          'same_request_concurrent_replay',
          'readonly_independent_proof',
        ],
      }),
    );
    return;
  }
  ensure(
    args.length === 3 && args[0] === '--run' && args[1] === '--config',
    'use_plan_or_explicit_run_config',
  );
  const configFile = resolve(args[2]);
  ensure(
    configFile === resolve(directory, 'local-runtime.private.json'),
    'pinned_explicit_private_config_required',
  );
  const config = validateRuntime(await readJson(configFile));
  const prerequisites = {
    financial: await readJson(resolve(directory, 'local-financial-report.json')),
    browser: await readJson(resolve(directory, 'local-browser-financial-report.json')),
    recovery: await readJson(resolve(directory, 'recovery/recovery-report.json')),
    recoveryApplication: await readJson(resolve(directory, 'recovery/application-report.json')),
  };
  ensure(
    prerequisites.financial.passed === true &&
      prerequisites.browser.passed === true &&
      prerequisites.recovery.passed === true &&
      prerequisites.recoveryApplication.passed === true,
    'complete_browser_financial_and_recovery_acceptance_first',
  );
  const fixture = readSealedLoginFixture(resolve(directory, 'local-financial-login.private.dpapi'));
  const result = await runCloseAcceptance(config, fixture, prerequisites);
  console.log(
    JSON.stringify({
      passed: result.report.passed,
      report: result.reportFile,
      financialSqlWrites: false,
      realGoTrue: true,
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
          error instanceof CloseAcceptanceError
            ? error.message
            : 'annual_close_preflight_failed_details_withheld',
      }),
    );
    process.exitCode = 1;
  });
