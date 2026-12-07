/** Prepared actual GoTrue regression. Offline unless root explicitly supplies --run.
 * Only the existing sealed synthetic company's status may be temporarily changed.
 * No financial SQL writes, new fixtures, credentials resets or hosted requests.
 */
import { readFile, writeFile, lstat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PROJECT,
  ORIGIN,
  validateRuntime,
  loadRuntime,
  verifyLocalMarker,
  localOnlyFetch,
  independentSql,
  readSealedLoginFixture,
} from './local-financial-acceptance.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const directory = resolve(root, '.tmp/infrastructure');
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
class GuardError extends Error {}
const ensure = (condition, code) => {
  if (!condition) throw new GuardError(code);
};

export function validateSettingsFixture(fixture, financial, closing) {
  ensure(
    fixture?.format === 'erpx_local_financial_login_v1' &&
      fixture.projectId === PROJECT &&
      fixture.apiUrl === ORIGIN &&
      fixture.appUrl === 'http://127.0.0.1:5373' &&
      fixture.syntheticOnly === true &&
      uuid.test(fixture.companyId) &&
      uuid.test(fixture.runId) &&
      uuid.test(fixture.actors?.admin?.userId) &&
      fixture.ids?.actors?.admin === fixture.actors.admin.userId &&
      typeof fixture.actors.admin.email === 'string' &&
      typeof fixture.actors.admin.password === 'string' &&
      fixture.actors.admin.password.length >= 16,
    'sealed_original_synthetic_fixture_required',
  );
  ensure(
    financial?.format === 'erpx_actual_local_financial_acceptance_v1' &&
      financial.projectId === PROJECT &&
      financial.passed === true &&
      financial.ids?.companyId === fixture.companyId &&
      financial.ids?.actors?.admin === fixture.actors.admin.userId &&
      closing?.format === 'erpx_actual_local_financial_close_v1' &&
      closing.projectId === PROJECT &&
      closing.passed === true &&
      closing.companyId === fixture.companyId &&
      closing.fixtureRunId === fixture.runId &&
      closing.originalPreCloseEvidencePreserved === true &&
      closing.after?.sourceHash === closing.before?.sourceHash &&
      closing.after?.totalJournals === 8,
    'matching_passed_original_financial_and_close_evidence_required',
  );
  return fixture;
}

/** Keep restoration mandatory even if suspension has an uncertain response. */
export async function exerciseSuspendedSettingsGuard(actions) {
  let attempted = false;
  try {
    attempted = true;
    const suspended = await actions.suspend();
    ensure(suspended === true, 'exact_synthetic_company_suspension_required');
    const result = await actions.invoke();
    ensure(
      result?.error?.code === '42501' && result.data == null,
      'suspended_administrator_settings_was_not_denied',
    );
    return { denied: true, sqlstate: '42501' };
  } finally {
    if (attempted) {
      const restored = await actions.restore();
      ensure(restored === true, 'critical_synthetic_company_restore_failed');
      ensure(
        (await actions.verifyRestored()) === true,
        'critical_restored_company_not_independently_active',
      );
    }
  }
}

function snapshot(fixture) {
  ensure(uuid.test(fixture.companyId), 'bounded_company_id_required');
  const company = `'${fixture.companyId}'::uuid`;
  return JSON.parse(
    independentSql(
      `SELECT json_build_object('migrationPresent',EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20261205010007'),'company',(SELECT json_build_object('id',c.id,'name',c.name,'legal_name',c.legal_name,'tax_id',c.tax_id,'currency',c.currency,'timezone',c.timezone,'status',c.status,'onboarding_owner_id',c.onboarding_owner_id) FROM public.companies c WHERE c.id=${company}),'companyHash',(SELECT md5((to_jsonb(c)-'updated_at')::text) FROM public.companies c WHERE c.id=${company}),'settingsEvents',(SELECT count(*) FROM public.company_setting_events WHERE company_id=${company}),'journalCount',(SELECT count(*) FROM public.journal_entries WHERE company_id=${company}),'journalHash',(SELECT md5(coalesce(string_agg((to_jsonb(j)||jsonb_build_object('line',to_jsonb(l)))::text,',' ORDER BY j.id,l.id),'')) FROM public.journal_entries j LEFT JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id WHERE j.company_id=${company}),'inventoryHash',(SELECT md5(coalesce(string_agg(to_jsonb(i)::text,',' ORDER BY i.id),'')) FROM public.inventory i JOIN public.products p ON p.id=i.product_id WHERE p.company_id=${company}),'invoiceHash',(SELECT md5(coalesce(string_agg(to_jsonb(i)::text,',' ORDER BY i.id),'')) FROM public.invoices i WHERE i.company_id=${company}),'paymentHash',(SELECT md5(coalesce(string_agg(to_jsonb(p)::text,',' ORDER BY p.id),'')) FROM public.payments p WHERE p.company_id=${company}))`,
    ),
  );
}

export function verifyGuardEvidence(before, after) {
  ensure(after.company?.status === 'active', 'synthetic_company_not_restored_active');
  for (const key of [
    'companyHash',
    'settingsEvents',
    'journalCount',
    'journalHash',
    'inventoryHash',
    'invoiceHash',
    'paymentHash',
  ])
    ensure(before[key] === after[key], 'unexpected_change_to_' + key);
  return true;
}

async function readReport(filename) {
  const stat = await lstat(filename);
  ensure(stat.isFile() && !stat.isSymbolicLink() && stat.size < 250000, 'safe_report_required');
  return JSON.parse((await readFile(filename, 'utf8')).replace(/^\uFEFF/, ''));
}

export async function runSettingsGuard(config, fixture, financial, closing) {
  validateRuntime(config);
  validateSettingsFixture(fixture, financial, closing);
  verifyLocalMarker();
  const before = snapshot(fixture);
  ensure(before.migrationPresent === true, 'reviewed_10007_migration_required');
  ensure(
    before.company?.id === fixture.companyId &&
      before.company.name === 'LOCAL FINANCIAL ACCEPTANCE ' + fixture.runId &&
      before.company.onboarding_owner_id === fixture.actors.admin.userId &&
      before.company.status === 'active' &&
      before.journalCount === closing.after.totalJournals,
    'exact_original_active_synthetic_company_required',
  );
  const { createClient } = await import('@supabase/supabase-js');
  const options = {
    global: { fetch: localOnlyFetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  };
  const admin = createClient(ORIGIN, config.anonKey, options);
  const service = createClient(ORIGIN, config.serviceRoleKey, options);
  const reportFile = resolve(directory, 'local-settings-guard-report.json');
  const report = {
    format: 'erpx_actual_local_suspended_settings_guard_v1',
    projectId: PROJECT,
    companyId: fixture.companyId,
    fixtureRunId: fixture.runId,
    realGoTrue: true,
    manuallyMintedTokens: false,
    financialSqlWrites: false,
    serviceRoleScope: 'temporary_exact_synthetic_company_status_only',
    hostedRequests: 0,
    externalProviderRequests: 0,
    startedAt: new Date().toISOString(),
    passed: false,
  };
  try {
    const actor = fixture.actors.admin;
    const signed = await admin.auth.signInWithPassword({
      email: actor.email,
      password: actor.password,
    });
    ensure(!signed.error && signed.data.user?.id === actor.userId, 'real_admin_login_required');
    const user = await admin.from('users').select('*').eq('id', actor.userId).single();
    ensure(
      !user.error &&
        user.data?.company_id === fixture.companyId &&
        user.data.status === 'active' &&
        user.data.branch_id === null,
      'trusted_company_wide_admin_required',
    );
    const role = await admin.from('roles').select('*').eq('id', user.data.role_id).single();
    ensure(
      !role.error &&
        ['admin', 'owner', 'super_admin'].includes(role.data?.name) &&
        (role.data.company_id === null || role.data.company_id === fixture.companyId) &&
        (role.data.status == null || role.data.status === 'active'),
      'trusted_active_admin_role_required',
    );
    const setStatus = async (status) => {
      verifyLocalMarker();
      const result = await service
        .from('companies')
        .update({ status })
        .eq('id', fixture.companyId)
        .eq('name', 'LOCAL FINANCIAL ACCEPTANCE ' + fixture.runId)
        .eq('onboarding_owner_id', fixture.actors.admin.userId)
        .select('id,status');
      return (
        !result.error &&
        result.data?.length === 1 &&
        result.data[0].id === fixture.companyId &&
        result.data[0].status === status
      );
    };
    const denied = await exerciseSuspendedSettingsGuard({
      suspend: () => setStatus('suspended'),
      invoke: () =>
        admin.rpc('update_company_settings', {
          p_company_id: fixture.companyId,
          p_name: before.company.name,
          p_legal_name: before.company.legal_name,
          p_tax_id: before.company.tax_id,
          p_currency: before.company.currency,
          p_timezone: before.company.timezone,
        }),
      restore: () => setStatus('active'),
      verifyRestored: () => snapshot(fixture).company?.status === 'active',
    });
    const after = snapshot(fixture);
    verifyGuardEvidence(before, after);
    report.denied = denied.denied;
    report.sqlstate = denied.sqlstate;
    report.companyRestoredActive = true;
    report.companyBusinessFieldsUnchanged = before.companyHash === after.companyHash;
    report.settingsAuditUnchanged = before.settingsEvents === after.settingsEvents;
    report.financialFactsUnchanged = true;
    report.journalCount = after.journalCount;
    report.passed = true;
  } catch (error) {
    report.failure = error instanceof GuardError ? error.message : 'guard_failed_details_withheld';
  } finally {
    for (const client of [admin, service]) client.auth.stopAutoRefresh();
    try {
      await admin.auth.signOut({ scope: 'local' });
    } catch {
      /* No credentials or upstream details are included in the report. */
    }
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
        configRead: false,
        writesPerformed: false,
        hostedRequests: false,
        financialSqlWrites: false,
        requires: ['sealed_original_fixture', 'passed_financial_and_close_reports', '10007'],
        actions: [
          'real_existing_admin_login',
          'temporarily_suspend_exact_synthetic_company',
          'expect_settings_rpc_42501',
          'restore_active_in_finally',
          'independently_prove_no_name_audit_or_financial_change',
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
  const config = await loadRuntime(configFile);
  const financial = await readReport(resolve(directory, 'local-financial-report.json'));
  const closing = await readReport(resolve(directory, 'local-financial-close-report.json'));
  const fixture = readSealedLoginFixture(resolve(directory, 'local-financial-login.private.dpapi'));
  const result = await runSettingsGuard(config, fixture, financial, closing);
  console.log(
    JSON.stringify({
      report: result.reportFile,
      passed: result.report.passed,
      companyRestoredActive: result.report.companyRestoredActive === true,
      financialFactsUnchanged: result.report.financialFactsUnchanged === true,
      failure: result.report.failure,
    }),
  );
  if (!result.report.passed) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch((error) => {
    console.error(
      JSON.stringify({
        passed: false,
        failure: error instanceof GuardError ? error.message : 'guard_failed_details_withheld',
      }),
    );
    process.exitCode = 1;
  });
