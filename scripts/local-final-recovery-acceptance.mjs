/** Final post-close DR application acceptance. Offline by default.
 * Never resets/restores/stops services, provisions users or generates a request.
 * The sole financial RPC replays the already completed annual-close intent.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSealedLoginFixture } from './local-financial-acceptance.mjs';
import { validateCloseFixture } from './local-financial-close-acceptance.mjs';

export const SOURCE = 'erpx-ai-sprint2b-20261205';
export const TARGET = 'erpx-ai-sprint2b-dr-20261205';
export const RECOVERY = 'http://127.0.0.1:57321';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const directory = resolve(root, '.tmp/infrastructure');
const finalDirectory = resolve(directory, 'recovery/final');
const bucket = 'erpx-private-documents';
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const hash32 = /^[a-f\d]{32}$/i;
const hash64 = /^[a-f\d]{64}$/i;
const accountBalances = {
  bank: 10125,
  receivables: 0,
  payables: -1300,
  inventory: 2000,
  input_vat: 300,
  output_vat: -150,
  revenue: 0,
  bank_fees: 0,
  capital: -10000,
  retained_earnings: -975,
  customer_advances: 0,
};
class FinalRecoveryError extends Error {}
const ensure = (condition, code) => {
  if (!condition) throw new FinalRecoveryError(code);
};
const identity = (value) => {
  ensure(uuid.test(value), 'final_fixture_identity_invalid');
  return value;
};
const sha = (value) => createHash('sha256').update(value).digest('hex');
const numeric = (value, expected) =>
  typeof value === 'number' && Number.isFinite(value) && value === expected;

export function validateConfigPath(filename, workspace = root) {
  const path = resolve(filename);
  ensure(
    path === resolve(workspace, '.tmp/infrastructure/recovery/local-runtime.private.json'),
    'explicit_pinned_final_recovery_config_required',
  );
  return path;
}
export function validateFinalPrerequisites(restore, annual, fixture) {
  validateCloseFixture(fixture);
  ensure(
    restore?.format === 'erpx_local_recovery_report_v1' &&
      restore.passed === true &&
      restore.sourceProject === SOURCE &&
      restore.targetProject === TARGET,
    'passed_final_source_target_restore_required',
  );
  ensure(
    [
      'authHashesMatched',
      'storageMetadataMatched',
      'storagePhysicalArchiveRestored',
      'allStorageFileHashesMatched',
      'catalogPoliciesGrantsMatched',
      'allApplicationSchemaSecurityMatched',
    ].every((key) => restore[key] === true),
    'complete_final_database_storage_security_restore_required',
  );
  ensure(
    annual?.format === 'erpx_actual_local_financial_close_v1' &&
      annual.passed === true &&
      annual.projectId === SOURCE &&
      annual.companyId === fixture.companyId &&
      annual.fixtureRunId === fixture.runId &&
      annual.originalPreCloseEvidencePreserved === true,
    'passed_matching_original_annual_report_required',
  );
  identity(annual.closeId);
  identity(annual.journalId);
  identity(annual.requests?.post);
  ensure(
    Number.isInteger(annual.approvedVersion) &&
      annual.approvedVersion > 0 &&
      annual.approvedVersion < 1000000,
    'original_approved_close_version_required',
  );
  ensure(
    /^\d{4}-\d{2}-\d{2}$/.test(annual.endsOn) &&
      hash32.test(annual.before?.sourceHash) &&
      annual.before.sourceHash === annual.after?.sourceHash &&
      annual.before.sourceJournals === 7 &&
      annual.after.sourceJournals === 7,
    'preserved_original_seven_journal_hash_required',
  );
  ensure(
    annual.after.totalJournals === 8 &&
      annual.after.closeJournals === 1 &&
      annual.after.closeAudit === 1 &&
      annual.after.periodLocked === true &&
      annual.retainedEarningsCredit === 975,
    'accepted_postclose_snapshot_required',
  );
  ensure(
    Object.entries(accountBalances).every(([key, value]) =>
      numeric(annual.after.balances?.[key], value),
    ) &&
      numeric(annual.after.trialBalance?.debit, 12425) &&
      numeric(annual.after.trialBalance?.credit, 12425),
    'accepted_postclose_balances_required',
  );
  const restoredAt = Date.parse(restore.restoredAt),
    closedAt = Date.parse(annual.finishedAt);
  ensure(
    Number.isFinite(restoredAt) && Number.isFinite(closedAt) && restoredAt >= closedAt,
    'final_restore_must_follow_accepted_close',
  );
  return annual.after;
}
export function validateAnnualReplay(rows, annual) {
  ensure(Array.isArray(rows) && rows.length === 1, 'one_completed_original_close_command_required');
  const command = rows[0];
  ensure(
    command.kind === 'year_close_post' &&
      command.request_id === annual.requests.post &&
      command.close === annual.closeId &&
      command.result_id === annual.closeId &&
      command.version === annual.approvedVersion &&
      uuid.test(command.request_id) &&
      Number.isInteger(command.version),
    'existing_annual_close_replay_binding_mismatch',
  );
  return {
    p_company: annual.companyId,
    p_close: annual.closeId,
    p_version: command.version,
    p_request: command.request_id,
  };
}
export async function replayExistingClose(rpc, snapshot, annual) {
  const args = validateAnnualReplay(snapshot.closeRequests, annual);
  const result = await rpc('post_financial_year_close', args);
  ensure(
    !result.error &&
      result.data?.id === annual.closeId &&
      result.data.status === 'posted' &&
      result.data.journal_id === annual.journalId,
    'final_restored_original_close_replay_failed',
  );
  return result.data;
}
export function assertReplayUnchanged(before, after) {
  ensure(
    JSON.stringify(after) === JSON.stringify(before),
    'final_restored_close_replay_changed_native_evidence',
  );
}
export function assertPostCloseSnapshot(snapshot, annual, fixture) {
  ensure(
    snapshot?.sourceHash === annual.after.sourceHash &&
      snapshot.sourceHash === annual.before.sourceHash &&
      snapshot.sourceJournals === 7 &&
      hash32.test(snapshot.journalHash) &&
      hash32.test(snapshot.stockHash),
    'restored_original_journal_or_stock_hash_invalid',
  );
  ensure(
    Object.entries(accountBalances).every(([key, value]) =>
      numeric(snapshot.balances?.[key], value),
    ) &&
      Object.entries(annual.after.balances).every(([key, value]) =>
        numeric(snapshot.balances[key], value),
      ),
    'restored_postclose_account_balances_mismatch',
  );
  ensure(
    snapshot.trialBalance?.debit === 12425 && snapshot.trialBalance?.credit === 12425,
    'restored_postclose_trial_balance_mismatch',
  );
  ensure(
    snapshot.totalJournals === 8 &&
      snapshot.allJournals === 8 &&
      snapshot.closeJournals === 1 &&
      snapshot.closeAudit === 1 &&
      snapshot.periodLocked === true,
    'restored_postclose_ledger_lock_or_audit_mismatch',
  );
  ensure(
    snapshot.inventoryQuantity === 10 &&
      snapshot.stockReceipts === 1 &&
      snapshot.invoiceDue === 0 &&
      snapshot.statementStatus === 'approved',
    'restored_postclose_operational_sources_mismatch',
  );
  ensure(
    snapshot.closeRecord?.id === annual.closeId &&
      snapshot.closeRecord.status === 'posted' &&
      snapshot.closeRecord.journal_id === annual.journalId &&
      snapshot.closeRecord.approved_by === fixture.actors.reviewer.userId &&
      snapshot.closeRecord.created_by === fixture.actors.accountant.userId,
    'restored_close_source_identity_mismatch',
  );
  ensure(
    snapshot.migrations?.count === 35 && snapshot.migrations.finalSecurity === 1,
    'reviewed_final_35_migration_baseline_required',
  );
  validateAnnualReplay(snapshot.closeRequests, annual);
  return true;
}
export function postCloseSnapshot(fixture, annual, run = execFileSync) {
  validateCloseFixture(fixture);
  const company = identity(fixture.companyId),
    close = identity(annual.closeId),
    ids = fixture.ids;
  identity(annual.requests?.post);
  const balances = Object.keys(accountBalances)
    .map((key) => {
      const account = identity(ids.accounts[key]?.id || ids.accounts[key]);
      return `'${key}',coalesce((SELECT sum(l.debit_amount-l.credit_amount) FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id WHERE j.company_id='${company}'::uuid AND j.status='posted' AND l.account_id='${account}'::uuid),0)`;
    })
    .join(',');
  const query = `BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT json_build_object(
'balances',json_build_object(${balances}),
'trialBalance',(SELECT json_build_object('debit',coalesce(sum(greatest(t.balance,0)),0),'credit',coalesce(sum(greatest(-t.balance,0)),0)) FROM (SELECT sum(l.debit_amount-l.credit_amount) balance FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id WHERE j.company_id='${company}'::uuid AND j.status='posted' GROUP BY l.account_id)t),
'sourceHash',(SELECT md5(coalesce(string_agg((to_jsonb(j)||jsonb_build_object('line',to_jsonb(l)))::text,',' ORDER BY j.id,l.id),'')) FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id WHERE j.company_id='${company}'::uuid AND j.status='posted' AND j.entry_number NOT LIKE 'FYCLOSE-%'),
'sourceJournals',(SELECT count(*) FROM public.journal_entries WHERE company_id='${company}'::uuid AND status='posted' AND entry_number NOT LIKE 'FYCLOSE-%'),
'journalHash',(SELECT md5(coalesce(string_agg((to_jsonb(j)||jsonb_build_object('line',to_jsonb(l)))::text,',' ORDER BY j.id,l.id),'')) FROM public.journal_entries j LEFT JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id WHERE j.company_id='${company}'::uuid),
'totalJournals',(SELECT count(*) FROM public.journal_entries WHERE company_id='${company}'::uuid AND status='posted'),
'allJournals',(SELECT count(*) FROM public.journal_entries WHERE company_id='${company}'::uuid),
'closeJournals',(SELECT count(*) FROM public.journal_entries WHERE company_id='${company}'::uuid AND entry_number='FYCLOSE-${close}'),
'closeAudit',(SELECT count(*) FROM public.audit_logs WHERE company_id='${company}'::uuid AND entity_type='financial_year_close' AND entity_id='${close}'::uuid AND action='financial_year_closed'),
'periodLocked',(SELECT bool_and(p.locked) FROM public.financial_periods p JOIN public.financial_year_closes c ON c.company_id=p.company_id AND c.starts_on=p.starts_on AND c.ends_on=p.ends_on WHERE c.id='${close}'::uuid AND c.company_id='${company}'::uuid),
'closeRecord',(SELECT json_build_object('id',id,'status',status,'created_by',created_by,'approved_by',approved_by,'journal_id',journal_id) FROM public.financial_year_closes WHERE id='${close}'::uuid AND company_id='${company}'::uuid),
'inventoryQuantity',(SELECT coalesce(sum(i.quantity_available),0) FROM public.inventory i JOIN public.products p ON p.id=i.product_id JOIN public.warehouses w ON w.id=i.warehouse_id WHERE p.company_id='${company}'::uuid AND w.company_id='${company}'::uuid AND i.product_id='${identity(ids.productId)}'::uuid AND i.warehouse_id='${identity(ids.warehouseId)}'::uuid),
'stockReceipts',(SELECT count(*) FROM public.inventory_movements WHERE company_id='${company}'::uuid AND reference_id='${identity(ids.supplierBillId)}'::uuid),
'stockHash',md5((SELECT coalesce(string_agg(to_jsonb(i)::text,',' ORDER BY i.id),'') FROM public.inventory i JOIN public.products p ON p.id=i.product_id JOIN public.warehouses w ON w.id=i.warehouse_id WHERE p.company_id='${company}'::uuid AND w.company_id='${company}'::uuid AND i.product_id='${ids.productId}'::uuid AND i.warehouse_id='${ids.warehouseId}'::uuid)||'|'||(SELECT coalesce(string_agg(to_jsonb(m)::text,',' ORDER BY m.id),'') FROM public.inventory_movements m WHERE m.company_id='${company}'::uuid AND m.reference_id='${ids.supplierBillId}'::uuid)),
'invoiceDue',(SELECT amount_due FROM public.invoices WHERE id='${identity(ids.invoiceId)}'::uuid AND company_id='${company}'::uuid),
'statementStatus',(SELECT status FROM public.bank_statements WHERE id='${identity(ids.statementId)}'::uuid AND company_id='${company}'::uuid),
'migrations',(SELECT json_build_object('count',count(*),'finalSecurity',count(*) FILTER(WHERE version='20261205010007')) FROM supabase_migrations.schema_migrations),
'closeRequests',(SELECT coalesce(json_agg(json_build_object('kind',kind,'request_id',request_id,'close',payload->>'close','version',(payload->>'version')::integer,'result_id',result_id) ORDER BY request_id),'[]') FROM public.financial_command_requests WHERE company_id='${company}'::uuid AND kind='year_close_post' AND payload->>'close'='${close}' AND result_id='${close}'::uuid));
COMMIT;`;
  const raw = run(
    'docker',
    [
      'exec',
      '-i',
      'supabase_db_' + TARGET,
      'psql',
      '-U',
      'supabase_admin',
      '-d',
      'postgres',
      '-X',
      '-qAt',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      input: query,
      timeout: 30000,
    },
  );
  return JSON.parse(raw.trim());
}
async function jsonFile(filename, max = 2000000) {
  const stat = await lstat(filename);
  ensure(
    stat.isFile() && !stat.isSymbolicLink() && stat.size <= max,
    'final_recovery_metadata_file_unsafe',
  );
  return JSON.parse((await readFile(filename, 'utf8')).replace(/^\uFEFF/, ''));
}
export async function runFinalRecovery(config) {
  // Existing DR helpers are imported only in explicit run mode. Their module is
  // already present in the integrated candidate; offline plan never loads it.
  const { validateRuntime, verifyMarker, scopedFetch, validateStorageProof, safeStorageContext } =
    await import('./local-recovery-acceptance.mjs');
  validateRuntime(config, true);
  verifyMarker(true);
  const fixture = readSealedLoginFixture(resolve(directory, 'local-financial-login.private.dpapi'));
  const annual = await jsonFile(resolve(directory, 'local-financial-close-report.json'));
  const restore = await jsonFile(resolve(finalDirectory, 'recovery-report.json'));
  validateFinalPrerequisites(restore, annual, fixture);
  const proof = validateStorageProof(
    await jsonFile(resolve(directory, 'financial-recovery-storage.json')),
    fixture.companyId,
  );
  ensure(
    proof.userId === fixture.actors.admin.userId,
    'restored_original_storage_uploader_required',
  );
  const transport = scopedFetch(true),
    { createClient } = await import('@supabase/supabase-js');
  const clients = [];
  const make = (key) => {
    const api = createClient(RECOVERY, key, {
      global: { fetch: transport },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    clients.push(api);
    return api;
  };
  const report = {
    format: 'erpx_local_final_recovery_application_v1',
    sourceProject: SOURCE,
    targetProject: TARGET,
    companyId: fixture.companyId,
    fixtureRunId: fixture.runId,
    closeId: annual.closeId,
    startedAt: new Date().toISOString(),
    passed: false,
    originalPasswordLogins: 0,
    manuallyMintedTokens: false,
    hostedRequests: 0,
    providerRequests: 0,
    credentialsSaved: false,
    financialSqlWrites: false,
    newFinancialRequests: 0,
    businessWrites: 0,
    idempotentReplayCalls: 0,
    checks: [],
  };
  const stage = async (name, work) => {
    const entry = { name, passed: false };
    report.checks.push(entry);
    await work();
    entry.passed = true;
    console.log('PASS ' + name);
  };
  try {
    const actors = {};
    await stage(
      'final_restored_three_original_gotrue_passwords_and_trusted_memberships',
      async () => {
        for (const role of ['admin', 'accountant', 'reviewer']) {
          const actor = fixture.actors[role],
            api = make(config.anonKey);
          const signed = await api.auth.signInWithPassword({
            email: actor.email,
            password: actor.password,
          });
          ensure(
            !signed.error && signed.data.user?.id === actor.userId && signed.data.session,
            'final_restored_original_password_login_failed',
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
            'final_restored_actor_membership_mismatch',
          );
          const roles = await api.rpc('get_user_roles', { p_user_id: actor.userId });
          ensure(
            !roles.error &&
              roles.data?.length === 1 &&
              roles.data[0].role_name === (role === 'reviewer' ? 'manager' : role),
            'final_restored_primary_role_mismatch',
          );
          actors[role] = api;
          report.originalPasswordLogins++;
        }
      },
    );
    await stage('final_restored_private_storage_original_bytes_and_sha256', async () => {
      const result = await actors.admin.storage.from(bucket).download(proof.key);
      const bytes =
        !result.error && result.data && typeof result.data.arrayBuffer === 'function'
          ? Buffer.from(await result.data.arrayBuffer())
          : null;
      report.storageDownload = safeStorageContext(
        result.error,
        bytes?.length,
        proof.bytes,
        bytes && sha(bytes) === proof.sha256,
      );
      ensure(
        !result.error &&
          report.storageDownload.byteCountMatches &&
          report.storageDownload.sha256Matches,
        'final_restored_original_storage_bytes_mismatch',
      );
    });
    await stage('final_restored_private_storage_signed_url_and_anonymous_denial', async () => {
      const signed = await actors.admin.storage.from(bucket).createSignedUrl(proof.key, 60);
      ensure(!signed.error && signed.data?.signedUrl, 'final_restored_signed_url_failed');
      const response = await transport(signed.data.signedUrl),
        bytes = Buffer.from(await response.arrayBuffer());
      ensure(
        response.status === 200 && bytes.length === proof.bytes && sha(bytes) === proof.sha256,
        'final_restored_signed_url_bytes_mismatch',
      );
      const anonymous = await transport(
        actors.admin.storage.from(bucket).getPublicUrl(proof.key).data.publicUrl,
      );
      ensure(anonymous.status !== 200, 'final_restored_private_storage_anonymous_not_denied');
    });
    await stage(
      'final_restored_existing_foreign_storage_download_and_signed_url_denied',
      async () => {
        const security = await jsonFile(resolve(directory, 'local-auth-fixture-ids.json'));
        const foreign = security.storageRecovery;
        ensure(
          security.projectId === SOURCE &&
            foreign?.bucket === bucket &&
            typeof foreign.key === 'string' &&
            foreign.key.length < 1024 &&
            !foreign.key.includes('..') &&
            uuid.test(foreign.key.split('/')[0]) &&
            foreign.key.split('/')[0] !== fixture.companyId &&
            hash64.test(foreign.sha256),
          'final_existing_foreign_storage_proof_required',
        );
        const exists = await make(config.serviceRoleKey).storage.from(bucket).download(foreign.key);
        ensure(
          !exists.error && sha(Buffer.from(await exists.data.arrayBuffer())) === foreign.sha256,
          'final_restored_foreign_storage_fixture_missing',
        );
        const denied = await actors.admin.storage.from(bucket).download(foreign.key),
          signed = await actors.admin.storage.from(bucket).createSignedUrl(foreign.key, 60);
        ensure(!!denied.error && !!signed.error, 'final_restored_foreign_storage_isolation_failed');
      },
    );
    await stage('final_restored_native_workspace_closed_year_and_four_zero_controls', async () => {
      const result = await actors.accountant.rpc('financial_workspace', {
          p_company: fixture.companyId,
        }),
        data = result.data,
        ids = fixture.ids;
      ensure(
        !result.error &&
          data?.bank_accounts?.some(
            (row) => row.id === ids.bankAccountId && row.currency_code === 'SAR',
          ) &&
          data?.statements?.some(
            (row) => row.id === ids.statementId && row.status === 'approved',
          ) &&
          data?.bills?.some((row) => row.id === ids.supplierBillId && row.status === 'posted') &&
          data?.receivable_invoices?.some(
            (row) => row.id === ids.invoiceId && Number(row.amount_due) === 0,
          ) &&
          data?.closes?.some(
            (row) =>
              row.id === annual.closeId &&
              row.status === 'posted' &&
              row.journal_id === annual.journalId,
          ),
        'final_restored_native_workspace_mismatch',
      );
      const reconciliation = await actors.accountant.rpc('read_financial_reconciliation', {
        p_company: fixture.companyId,
        p_as_of: annual.endsOn,
      });
      ensure(
        !reconciliation.error &&
          reconciliation.data?.currency_code === 'SAR' &&
          ['AR', 'AP', 'inventory', 'bank'].every(
            (key) =>
              reconciliation.data[key]?.ready === true &&
              numeric(reconciliation.data[key].difference, 0),
          ),
        'final_restored_postclose_reconciliation_mismatch',
      );
      const expected = { AR: 0, AP: 1300, inventory: 2000, bank: 10125 };
      ensure(
        Object.entries(expected).every(
          ([key, value]) =>
            numeric(reconciliation.data[key].ledger, value) &&
            numeric(reconciliation.data[key].subledger, value),
        ),
        'final_restored_postclose_control_balances_mismatch',
      );
      report.reconciliation = reconciliation.data;
    });
    await stage('final_restored_independent_postclose_ledger_stock_and_source_hash', async () => {
      verifyMarker(true);
      report.before = postCloseSnapshot(fixture, annual);
      assertPostCloseSnapshot(report.before, annual, fixture);
    });
    await stage(
      'final_restored_exact_completed_close_replay_changes_no_journal_stock_or_hash',
      async () => {
        verifyMarker(true);
        report.idempotentReplayCalls++;
        await replayExistingClose(
          (name, args) => actors.admin.rpc(name, args),
          report.before,
          annual,
        );
        verifyMarker(true);
        report.after = postCloseSnapshot(fixture, annual);
        assertPostCloseSnapshot(report.after, annual, fixture);
        assertReplayUnchanged(report.before, report.after);
        report.originalSevenSourceHashPreserved = true;
        report.existingCloseReplayUnchanged = true;
      },
    );
    report.passed = true;
  } catch (error) {
    report.failure =
      error instanceof FinalRecoveryError
        ? error.message
        : 'final_recovery_application_failed_details_withheld';
  } finally {
    for (const api of clients) api.auth.stopAutoRefresh();
    report.finishedAt = new Date().toISOString();
    await mkdir(finalDirectory, { recursive: true });
    await writeFile(
      resolve(finalDirectory, 'application-report.json'),
      JSON.stringify(report, null, 2) + '\n',
      { mode: 0o600 },
    );
  }
  return report;
}
export async function main(args = process.argv.slice(2)) {
  if (!args.length || (args.length === 1 && args[0] === '--plan')) {
    console.log(
      JSON.stringify({
        mode: 'offline_plan',
        sourceProject: SOURCE,
        targetProject: TARGET,
        apiOrigin: RECOVERY,
        configRead: false,
        writesPerformed: false,
        financialSqlWrites: false,
        hostedRequests: false,
        newRequestGenerated: false,
        replay: 'existing_completed_annual_close_only',
        requires: [
          'passed_final_postclose_restore',
          'original_sealed_password_fixture',
          'passed_matching_annual_report',
          'owned_dr_labels_network_ports_and_marker',
          'same_original_approved_version_and_post_request',
        ],
      }),
    );
    return;
  }
  ensure(
    args.length === 3 && args[0] === '--run' && args[1] === '--config',
    'use_plan_or_explicit_final_recovery_run',
  );
  const config = await jsonFile(validateConfigPath(args[2]), 16384),
    report = await runFinalRecovery(config);
  console.log(
    JSON.stringify({
      passed: report.passed,
      checks: report.checks.filter((row) => row.passed).length,
      report: '.tmp/infrastructure/recovery/final/application-report.json',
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
        failure:
          error instanceof FinalRecoveryError
            ? error.message
            : 'final_recovery_check_failed_details_withheld',
      }),
    );
    process.exitCode = 1;
  });
