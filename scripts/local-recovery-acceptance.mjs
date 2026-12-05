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
  const acceptance = await jsonFile(resolve(directory, 'local-financial-acceptance-report.json'));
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
  const report = { format: 'erpx_local_recovery_application_v1', sourceProject: SOURCE, targetProject: TARGET, startedAt: new Date().toISOString(), passed: false, originalPasswordLogins: 0, manuallyMintedTokens: false, hostedRequests: 0, providerRequests: 0, credentialsSaved: false, businessWrites: 0, checks: [] };
  const stage = async (name, work) => { await work(); report.checks.push({ name, passed: true }); console.log('PASS ' + name); };
  try {
    let admin;
    await stage('restored_original_real_gotrue_logins_and_company_membership', async () => {
      for (const label of ['admin', 'accountant', 'reviewer']) { const actor = await login(label); if (label === 'admin') { ensure(actor.profile.id === proof.userId, 'restored_storage_original_uploader_mismatch'); admin = actor.api; } report.originalPasswordLogins++; }
    });
    await stage('restored_private_storage_real_auth_bytes_and_sha256', async () => {
      const result = await admin.storage.from(bucket).download(proof.key);
      ensure(!result.error && result.data.size === proof.bytes && sha(Buffer.from(await result.data.arrayBuffer())) === proof.sha256, 'restored_real_auth_storage_bytes_mismatch');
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
