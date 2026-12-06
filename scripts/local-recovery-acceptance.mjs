/** Local recovery application proof. Default is offline; never starts/stops/restores.
 * --prepare-storage is an explicit pre-backup upload with the sealed financial
 * actor. --run reads restored bytes using original real GoTrue credentials.
 */
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
export const SOURCE = 'erpx-ai-sprint2b-20261205';
export const TARGET = 'erpx-ai-sprint2b-dr-20261205';
export const MAIN = 'http://127.0.0.1:56321';
export const RECOVERY = 'http://127.0.0.1:57321';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const directory = resolve(root, '.tmp/infrastructure');
const bucket = 'erpx-private-documents';
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
class RecoveryError extends Error {}
function ensure(value, code) { if (!value) throw new RecoveryError(code); }
const sha = value => createHash('sha256').update(value).digest('hex');
export function validateRuntime(value, recovery) {
  const project = recovery ? TARGET : SOURCE;
  const origin = recovery ? RECOVERY : MAIN;
  ensure(value?.projectId === project && value.apiUrl === origin, 'recovery_runtime_identity_mismatch');
  const db = new URL(value.databaseUrl);
  ensure(['postgres:', 'postgresql:'].includes(db.protocol) && db.hostname === '127.0.0.1' && db.port === (recovery ? '57322' : '56322'), 'recovery_database_target_mismatch');
  ensure(typeof value.anonKey === 'string' && value.anonKey.length > 30 && typeof value.serviceRoleKey === 'string' && value.serviceRoleKey.length > 30 && value.anonKey !== value.serviceRoleKey, 'recovery_local_keys_missing');
  return value;
}
export function validateOwnedContainers(rows, recovery, workspace = root) {
  const project = recovery ? TARGET : SOURCE;
  const expectedWork = resolve(workspace, ...(recovery ? ['.tmp', 'recovery-target'] : []));
  const network = recovery ? 'erpx-sprint2b-dr-20261205' : 'erpx-sprint2b-20261205';
  ensure(Array.isArray(rows) && rows.length === 2, 'recovery_owned_containers_required');
  for (const [service, port, hostPort] of [['db', '5432/tcp', recovery ? '57322' : '56322'], ['kong', '8000/tcp', recovery ? '57321' : '56321']]) {
    const row = rows.find(value => value.Name === '/supabase_' + service + '_' + project);
    const labels = row?.Config?.Labels;
    ensure(row?.State?.Running && labels?.['com.supabase.cli.project'] === project && typeof labels?.['com.supabase.cli.workdir'] === 'string' && resolve(labels['com.supabase.cli.workdir']) === expectedWork, 'recovery_container_ownership_mismatch');
    ensure(Object.hasOwn(row.NetworkSettings?.Networks || {}, network), 'recovery_container_network_mismatch');
    const bindings = row.HostConfig?.PortBindings?.[port];
    ensure(Array.isArray(bindings) && bindings.length && bindings.every(item => item.HostIp === '127.0.0.1' && item.HostPort === hostPort), 'recovery_container_port_mismatch');
    ensure(Object.values(row.HostConfig.PortBindings).flat().every(item => item?.HostIp === '127.0.0.1'), 'recovery_nonloopback_binding_refused');
  }
}
export function verifyMarker(recovery, run = execFileSync) {
  const project = recovery ? TARGET : SOURCE;
  const db = 'supabase_db_' + project;
  const options = { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000 };
  validateOwnedContainers(JSON.parse(run('docker', ['inspect', db, 'supabase_kong_' + project], options)), recovery);
  const marker = run('docker', ['exec', db, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', "SELECT project_id||'|'||synthetic_only::text FROM private.erpx_local_environment WHERE singleton"], options).trim();
  ensure(marker === project + '|true', 'recovery_synthetic_marker_required');
}
export function scopedFetch(recovery) {
  const origin = recovery ? RECOVERY : MAIN;
  return async (input, options = {}) => {
    const target = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
    ensure(target.origin === origin && !target.username && !target.password, 'recovery_nonlocal_request_refused');
    return fetch(input, { ...options, redirect: 'error', signal: options.signal ?? AbortSignal.timeout(20000) });
  };
}
async function jsonFile(filename, max = 32768) {
  const stat = await lstat(filename);
  ensure(stat.isFile() && !stat.isSymbolicLink() && stat.size <= max, 'recovery_metadata_file_unsafe');
  return JSON.parse((await readFile(filename, 'utf8')).replace(/^\uFEFF/, ''));
}
export function validateStorageProof(proof, company) {
  ensure(proof?.format === 'erpx_financial_recovery_storage_v1' && proof.projectId === SOURCE && proof.syntheticOnly === true && proof.companyId === company && uuid.test(company) && uuid.test(proof.branchId) && uuid.test(proof.userId), 'recovery_storage_identity_mismatch');
  ensure(proof.bucket === bucket && typeof proof.key === 'string' && proof.key.startsWith(company + '/' + proof.branchId + '/') && !proof.key.includes('..') && /^([0-9a-f]{64})$/.test(proof.sha256) && Number.isInteger(proof.bytes) && proof.bytes > 0 && proof.bytes < 1024, 'recovery_storage_proof_invalid');
  return proof;
}
export function validateFinancialEvidence(report, fixture) {
  ensure(report?.passed === true && report.projectId === SOURCE && report.ids?.companyId === fixture.companyId, 'recovery_financial_evidence_mismatch');
  for (const key of ['openingId', 'invoiceId', 'supplierBillId', 'statementId', 'productId', 'warehouseId', 'bankAccountId']) ensure(uuid.test(report.ids[key]) && (!fixture.ids?.[key] || fixture.ids[key] === report.ids[key]), 'recovery_financial_document_mismatch');
  ensure(uuid.test(fixture.ids?.accounts?.bank) && /^\d{4}-\d{2}-\d{2}$/.test(report.preClose?.businessDate), 'recovery_financial_basis_missing');
  ensure(report.preClose.postedJournalCount === 7 && report.preClose.trialBalance?.debit === 12450 && report.preClose.trialBalance?.credit === 12450 && report.preClose.balances?.bank === 10125 && report.preClose.inventoryQuantity === 10, 'recovery_financial_baseline_changed');
  return report;
}
export function validateReplayCommand(rows, opening) {
  ensure(Array.isArray(rows) && rows.length === 1, 'recovery_original_opening_request_required');
  const command = rows[0];
  ensure(uuid.test(command?.request_id) && command.record === opening && command.result_id === opening && Number.isInteger(command.version) && command.version > 0 && command.version < 1000000, 'recovery_original_opening_request_invalid');
  return command;
}
export function safeStorageContext(error, receivedBytes, expectedBytes, sha256Matches) {
  const context = { expectedBytes, receivedBytes: Number.isInteger(receivedBytes) ? receivedBytes : null, byteCountMatches: receivedBytes === expectedBytes, sha256Matches: sha256Matches === true };
  if (error) {
    const status = Number(error.statusCode ?? error.status);
    if (Number.isInteger(status) && status >= 100 && status <= 599) context.httpStatus = status;
    for (const [field, value] of [['errorCode', error.code], ['errorKind', error.name]]) if (typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(value)) context[field] = value;
  }
  return context;
}
/** Docker SQL is read-only and only targets the already-proven restored DB.
 * It returns aggregate synthetic evidence and the existing opening request ID,
 * never credentials, arbitrary command bodies, or personal/hosted records.
 */
export function financialSnapshot(report, fixture, run = execFileSync) {
  validateFinancialEvidence(report, fixture);
  const ids = report.ids, company = fixture.companyId, bank = fixture.ids.accounts.bank;
  ensure(uuid.test(company), 'recovery_financial_company_invalid');
  const query = `BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT json_build_object(
'bank',(SELECT coalesce(sum(l.debit_amount-l.credit_amount),0) FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id WHERE j.company_id='${company}'::uuid AND j.status='posted' AND l.account_id='${bank}'::uuid),
'trialDebit',(SELECT coalesce(sum(greatest(t.balance,0)),0) FROM(SELECT sum(l.debit_amount-l.credit_amount) balance FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id WHERE j.company_id='${company}'::uuid AND j.status='posted' GROUP BY l.account_id)t),
'trialCredit',(SELECT coalesce(sum(greatest(-t.balance,0)),0) FROM(SELECT sum(l.debit_amount-l.credit_amount) balance FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id WHERE j.company_id='${company}'::uuid AND j.status='posted' GROUP BY l.account_id)t),
'postedJournals',(SELECT count(*) FROM public.journal_entries WHERE company_id='${company}'::uuid AND status='posted'),
'allJournals',(SELECT count(*) FROM public.journal_entries WHERE company_id='${company}'::uuid),
'journalHash',(SELECT md5(coalesce(string_agg(to_jsonb(j)::text||to_jsonb(l)::text,',' ORDER BY j.id,l.id),'')) FROM public.journal_entries j LEFT JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id WHERE j.company_id='${company}'::uuid),
'inventoryQuantity',(SELECT coalesce(sum(i.quantity_available),0) FROM public.inventory i JOIN public.products p ON p.id=i.product_id JOIN public.warehouses w ON w.id=i.warehouse_id WHERE p.company_id='${company}'::uuid AND w.company_id='${company}'::uuid AND p.id='${ids.productId}'::uuid AND w.id='${ids.warehouseId}'::uuid),
'stockReceipts',(SELECT count(*) FROM public.inventory_movements WHERE company_id='${company}'::uuid AND reference_id='${ids.supplierBillId}'::uuid),
'openingRequests',(SELECT coalesce(json_agg(json_build_object('request_id',request_id,'record',payload->>'record','version',(payload->>'version')::integer,'result_id',result_id)),'[]') FROM public.financial_command_requests WHERE company_id='${company}'::uuid AND kind='opening_post' AND payload->>'record'='${ids.openingId}' AND result_id='${ids.openingId}'::uuid));
COMMIT;`;
  const result = run('docker', ['exec', '-i', 'supabase_db_' + TARGET, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1'], { encoding: 'utf8', windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], input: query, timeout: 20000 });
  return JSON.parse(result.trim());
}
async function dependencies(config, recovery) {
  verifyMarker(recovery);
  const { readSealedLoginFixture } = await import('./local-financial-acceptance.mjs');
  const fixture = readSealedLoginFixture(resolve(directory, 'local-financial-login.private.dpapi'));
  ensure(fixture?.projectId === SOURCE && fixture.apiUrl === MAIN && fixture.syntheticOnly === true && uuid.test(fixture.companyId), 'recovery_sealed_fixture_mismatch');
  const { createClient } = await import('@supabase/supabase-js');
  const transport = scopedFetch(recovery);
  const make = key => createClient(config.apiUrl, key, { global: { fetch: transport }, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const login = async label => {
    const actor = fixture.actors?.[label];
    ensure(uuid.test(actor?.userId) && typeof actor.email === 'string' && typeof actor.password === 'string', 'recovery_actor_missing');
    const api = make(config.anonKey);
    const result = await api.auth.signInWithPassword({ email: actor.email, password: actor.password });
    ensure(!result.error && result.data?.user?.id === actor.userId && result.data.session, 'restored_original_auth_login_failed');
    const profile = await api.from('users').select('id,company_id,branch_id,status').eq('id', actor.userId).single();
    ensure(!profile.error && profile.data.company_id === fixture.companyId && profile.data.status === 'active', 'recovery_actor_profile_mismatch');
    return { api, profile: profile.data };
  };
  return { fixture, login, transport, make };
}
async function signedBytes(api, key, transport, expected) {
  const signed = await api.storage.from(bucket).createSignedUrl(key, 60);
  ensure(!signed.error && signed.data?.signedUrl, 'recovery_real_auth_signed_url_failed');
  const response = await transport(signed.data.signedUrl);
  ensure(response.status === 200 && sha(Buffer.from(await response.arrayBuffer())) === expected, 'recovery_signed_url_bytes_mismatch');
}
export async function prepareStorage(config) {
  validateRuntime(config, false);
  const acceptance = await jsonFile(resolve(directory, 'local-financial-report.json'));
  ensure(acceptance.passed === true && acceptance.projectId === SOURCE, 'financial_acceptance_required_before_recovery_upload');
  const { fixture, login, transport } = await dependencies(config, false);
  const { api, profile } = await login('admin');
  const filename = resolve(directory, 'financial-recovery-storage.json');
  let existing;
  try { existing = await jsonFile(filename); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
  if (existing) {
    const proof = validateStorageProof(existing, fixture.companyId);
    ensure(proof.userId === profile.id, 'recovery_storage_original_uploader_mismatch');
    const bytes = await api.storage.from(bucket).download(proof.key);
    ensure(!bytes.error && sha(Buffer.from(await bytes.data.arrayBuffer())) === proof.sha256, 'existing_recovery_storage_proof_mismatch');
    return { prepared: true, reused: true, realGoTrueSession: true, uploaded: false, credentialsSaved: false };
  }
  const branches = await api.from('branches').select('id').eq('company_id', fixture.companyId).eq('status', 'active').limit(100);
  ensure(!branches.error && branches.data?.length, 'recovery_active_financial_branch_required');
  const branch = profile.branch_id || branches.data[0].id;
  ensure(uuid.test(branch) && branches.data.some(row => row.id === branch), 'recovery_financial_branch_mismatch');
  const bytes = Buffer.from('ERPX synthetic financial recovery proof\n' + fixture.runId + '\n', 'utf8');
  const key = fixture.companyId + '/' + branch + '/' + randomUUID() + '-financial-recovery.txt';
  const upload = await api.storage.from(bucket).upload(key, bytes, { contentType: 'text/plain', upsert: false });
  ensure(!upload.error, 'recovery_real_auth_storage_upload_failed');
  const proof = { format: 'erpx_financial_recovery_storage_v1', projectId: SOURCE, syntheticOnly: true, companyId: fixture.companyId, branchId: branch, userId: profile.id, bucket, key, sha256: sha(bytes), bytes: bytes.length, capturedAt: new Date().toISOString() };
  const downloaded = await api.storage.from(bucket).download(key);
  ensure(!downloaded.error && sha(Buffer.from(await downloaded.data.arrayBuffer())) === proof.sha256, 'recovery_prebackup_real_auth_bytes_failed');
  await signedBytes(api, key, transport, proof.sha256);
  await mkdir(directory, { recursive: true });
  await writeFile(filename, JSON.stringify(proof, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  return { prepared: true, reused: false, realGoTrueSession: true, uploaded: true, verifiedBytes: true, verifiedSignedUrl: true, credentialsSaved: false };
}
export async function verifyRecovery(config) {
  validateRuntime(config, true);
  const restore = await jsonFile(resolve(directory, 'recovery/recovery-report.json'));
  ensure(restore.passed === true && restore.sourceProject === SOURCE && restore.targetProject === TARGET, 'actual_database_and_storage_restore_required');
  const { fixture, login, transport, make } = await dependencies(config, true);
  const proof = validateStorageProof(await jsonFile(resolve(directory, 'financial-recovery-storage.json')), fixture.companyId);
  const financial = validateFinancialEvidence(await jsonFile(resolve(directory, 'local-financial-report.json')), fixture);
  const report = { format: 'erpx_local_recovery_application_v1', sourceProject: SOURCE, targetProject: TARGET, companyId: fixture.companyId, fixtureRunId: fixture.runId, startedAt: new Date().toISOString(), passed: false, originalPasswordLogins: 0, manuallyMintedTokens: false, hostedRequests: 0, providerRequests: 0, credentialsSaved: false, businessWrites: 0, idempotentReplayCalls: 0, checks: [] };
  const stage = async (name, work) => { await work(); report.checks.push({ name, passed: true }); console.log('PASS ' + name); };
  try {
    let admin, accountant;
    await stage('restored_original_real_gotrue_logins_and_company_membership', async () => {
      for (const label of ['admin', 'accountant', 'reviewer']) { const actor = await login(label); if (label === 'admin') { ensure(actor.profile.id === proof.userId, 'restored_storage_original_uploader_mismatch'); admin = actor.api; } if (label === 'accountant') accountant = actor.api; report.originalPasswordLogins++; }
    });
    await stage('restored_private_storage_real_auth_bytes_and_sha256', async () => {
      const result = await admin.storage.from(bucket).download(proof.key);
      const bytes = !result.error && result.data && typeof result.data.arrayBuffer === 'function' ? Buffer.from(await result.data.arrayBuffer()) : null;
      report.storageDownload = safeStorageContext(result.error, bytes?.length, proof.bytes, bytes && sha(bytes) === proof.sha256);
      ensure(!result.error && report.storageDownload.byteCountMatches && report.storageDownload.sha256Matches, 'restored_real_auth_storage_bytes_mismatch');
    });
    await stage('restored_private_storage_real_auth_signed_url_bytes', () => signedBytes(admin, proof.key, transport, proof.sha256));
    await stage('restored_private_storage_anonymous_download_denied', async () => {
      const response = await transport(admin.storage.from(bucket).getPublicUrl(proof.key).data.publicUrl);
      ensure(response.status !== 200, 'restored_private_storage_anonymous_not_denied');
    });
    await stage('restored_existing_foreign_company_object_and_signed_url_denied', async () => {
      const security = await jsonFile(resolve(directory, 'local-auth-fixture-ids.json'));
      const foreign = security.storageRecovery;
      ensure(security.projectId === SOURCE && foreign?.bucket === bucket && typeof foreign.key === 'string' && foreign.key.split('/')[0] !== fixture.companyId && /^[0-9a-f]{64}$/.test(foreign.sha256), 'restored_foreign_storage_fixture_required');
      // Confirm the foreign object exists, then test actual authenticated denial.
      const exists = await make(config.serviceRoleKey).storage.from(bucket).download(foreign.key);
      ensure(!exists.error && sha(Buffer.from(await exists.data.arrayBuffer())) === foreign.sha256, 'restored_foreign_storage_fixture_missing');
      ensure((await admin.storage.from(bucket).download(foreign.key)).error && (await admin.storage.from(bucket).createSignedUrl(foreign.key, 60)).error, 'restored_cross_company_storage_not_denied');
    });
    await stage('restored_native_financial_workspace_and_balanced_reconciliation', async () => {
      const workspace = await accountant.rpc('financial_workspace', { p_company: fixture.companyId });
      ensure(!workspace.error && workspace.data?.bank_accounts?.some(row => row.id === financial.ids.bankAccountId && row.currency_code === 'SAR') && workspace.data?.statements?.some(row => row.id === financial.ids.statementId && row.status === 'approved') && workspace.data?.bills?.some(row => row.id === financial.ids.supplierBillId && row.status === 'posted') && workspace.data?.receivable_invoices?.some(row => row.id === financial.ids.invoiceId && Number(row.amount_due) === 0), 'restored_native_financial_workspace_mismatch');
      const reconciliation = await accountant.rpc('read_financial_reconciliation', { p_company: fixture.companyId, p_as_of: financial.preClose.businessDate });
      ensure(!reconciliation.error && reconciliation.data?.currency_code === 'SAR' && ['AR', 'AP', 'inventory', 'bank'].every(key => reconciliation.data[key]?.ready === true && Number(reconciliation.data[key]?.difference) === 0), 'restored_financial_reconciliation_mismatch');
      ensure(Number(reconciliation.data.bank.ledger) === 10125 && Number(reconciliation.data.inventory.ledger) === 2000, 'restored_financial_ledger_values_mismatch');
      const inventory = await accountant.from('inventory').select('quantity_available').eq('product_id', financial.ids.productId).eq('warehouse_id', financial.ids.warehouseId).single();
      ensure(!inventory.error && Number(inventory.data?.quantity_available) === 10, 'restored_native_inventory_quantity_mismatch');
    });
    await stage('restored_original_opening_command_replay_keeps_journals_and_stock_unchanged', async () => {
      const before = financialSnapshot(financial, fixture);
      ensure(Number(before.bank) === 10125 && Number(before.trialDebit) === 12450 && Number(before.trialCredit) === 12450 && Number(before.postedJournals) === 7 && Number(before.inventoryQuantity) === 10 && Number(before.stockReceipts) === 1, 'restored_independent_financial_proof_mismatch');
      const command = validateReplayCommand(before.openingRequests, financial.ids.openingId);
      const replay = await accountant.rpc('post_opening_journal', { p_company: fixture.companyId, p_record: financial.ids.openingId, p_expected_version: command.version, p_request: command.request_id });
      report.idempotentReplayCalls++;
      ensure(!replay.error && replay.data?.id === financial.ids.openingId && replay.data?.status === 'posted', 'restored_original_opening_replay_failed');
      const after = financialSnapshot(financial, fixture);
      ensure(JSON.stringify(after) === JSON.stringify(before), 'restored_opening_replay_changed_journals_or_stock');
      report.financial = { nativeWorkspace: true, reconciliationDifferences: 0, bank: 10125, trialDebit: 12450, trialCredit: 12450, postedJournals: 7, inventoryQuantity: 10, originalOpeningReplayUnchanged: true };
    });
    report.passed = true;
  } catch (error) { report.failure = error instanceof RecoveryError ? error.message : 'recovery_application_check_failed_details_withheld'; }
  finally { report.finishedAt = new Date().toISOString(); await writeFile(resolve(directory, 'recovery/application-report.json'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 }); }
  return report;
}
export async function main(args = process.argv.slice(2)) {
  if (!args.length || (args.length === 1 && args[0] === '--plan')) { console.log(JSON.stringify({ mode: 'offline_plan', sourceProject: SOURCE, targetProject: TARGET, configRead: false, writesPerformed: false, hostedRequests: false, manuallyMintedTokens: false })); return; }
  ensure(args.length === 3 && ['--prepare-storage', '--run'].includes(args[0]) && args[1] === '--config', 'use_explicit_recovery_mode_and_config');
  const recovery = args[0] === '--run';
  const path = resolve(args[2]);
  ensure(path === resolve(directory, ...(recovery ? ['recovery', 'local-runtime.private.json'] : ['local-runtime.private.json'])), 'explicit_pinned_recovery_config_required');
  const config = validateRuntime(await jsonFile(path, 16384), recovery);
  const result = recovery ? await verifyRecovery(config) : await prepareStorage(config);
  console.log(JSON.stringify(recovery ? { passed: result.passed, checks: result.checks.length, ...(result.failure ? { failure: result.failure } : {}), report: '.tmp/infrastructure/recovery/application-report.json' } : result));
  if (recovery && !result.passed) process.exitCode = 1;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(JSON.stringify({ passed: false, failure: error instanceof RecoveryError ? error.message : 'recovery_check_failed_details_withheld' })); process.exitCode = 1; });
