/** Actual local GoTrue, REST/RPC, Storage and Edge acceptance. Default is offline.
 * Never mints JWTs, loads .env, uses hosted keys, or invokes an external provider.
 * --run --config <explicit local-runtime.private.json> requires root's DB marker.
 */
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { readFile, writeFile, mkdir, lstat } from 'node:fs/promises';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
export const PROJECT = 'erpx-ai-sprint2b-20261205';
export const ORIGIN = 'http://127.0.0.1:56321';
const DB_CONTAINER = 'supabase_db_' + PROJECT;
const BUCKET = 'erpx-private-documents';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
class AcceptanceError extends Error {}
function ensure(value, code) { if (!value) throw new AcceptanceError(code); }
export function validateRuntime(value) {
  ensure(value?.projectId === PROJECT && value.apiUrl === ORIGIN, 'local_target_mismatch');
  const database = new URL(value.databaseUrl);
  ensure(database.hostname === '127.0.0.1' && database.port === '56322' && ['postgres:', 'postgresql:'].includes(database.protocol), 'local_database_target_mismatch');
  ensure(typeof value.anonKey === 'string' && value.anonKey.length > 30 && typeof value.serviceRoleKey === 'string' && value.serviceRoleKey.length > 30 && value.anonKey !== value.serviceRoleKey, 'local_keys_missing');
  return value;
}
export function validateOwnedContainers(containers) {
  ensure(Array.isArray(containers) && containers.length === 2, 'owned_containers_required');
  for (const [service, internal, external] of [['db', '5432/tcp', '56322'], ['kong', '8000/tcp', '56321']]) {
    const item = containers.find(value => value.Name === '/supabase_' + service + '_' + PROJECT);
    ensure(item?.State?.Running === true && item.Config?.Labels?.['com.supabase.cli.project'] === PROJECT, 'owned_container_identity_mismatch');
    ensure(Object.hasOwn(item.NetworkSettings?.Networks || {}, 'erpx-sprint2b-20261205'), 'owned_container_network_mismatch');
    const bindings = item.HostConfig?.PortBindings?.[internal];
    ensure(Array.isArray(bindings) && bindings.length > 0 && bindings.every(row => row.HostIp === '127.0.0.1' && row.HostPort === external), 'loopback_container_binding_required');
    ensure(Object.values(item.HostConfig?.PortBindings || {}).flat().every(row => row && row.HostIp === '127.0.0.1'), 'external_container_binding_refused');
  }
}
export function verifyLocalMarker(run = execFileSync) {
  const options = { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000 };
  // Capture privately; never print inspect's environment or other config values.
  const containers = JSON.parse(run('docker', ['inspect', DB_CONTAINER, 'supabase_kong_' + PROJECT], options));
  validateOwnedContainers(containers);
  const marker = run('docker', ['exec', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', "SELECT project_id||'|'||synthetic_only::text FROM private.erpx_local_environment WHERE singleton"], options).trim();
  ensure(marker === PROJECT + '|true', 'disposable_database_marker_required');
}
async function nativeToolProbe(binary, input) {
  return new Promise((resolveProbe, reject) => {
    const child = spawn(binary, ['run', '--cached-only', '--no-prompt', '--allow-net=127.0.0.1:56321', '--allow-env=SUPABASE_URL,SUPABASE_ANON_KEY', resolve(root, 'scripts/local-ai-tool-authorization.ts')], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = ''; const timer = setTimeout(() => { child.kill(); reject(new AcceptanceError('native_tool_probe_timeout')); }, 90000);
    child.stdout.on('data', data => { output += data.toString(); if (output.length > 32768) child.kill(); });
    child.stderr.on('data', () => {}); // Never emit raw runtime transport details.
    child.on('error', () => { clearTimeout(timer); reject(new AcceptanceError('native_tool_probe_unavailable')); });
    child.on('exit', code => { clearTimeout(timer); try { const result = JSON.parse(output); ensure(code === 0 && result.passed === true, 'native_tool_probe_failed'); resolveProbe(result); } catch { reject(new AcceptanceError('native_tool_probe_failed')); } });
    child.stdin.end(JSON.stringify(input));
  });
}

async function loadRuntime(filename) {
  ensure(basename(filename) === 'local-runtime.private.json', 'explicit_private_local_config_required');
  const stat = await lstat(filename);
  ensure(stat.isFile() && !stat.isSymbolicLink() && stat.size < 16384, 'local_config_unsafe');
  return validateRuntime(JSON.parse((await readFile(filename, 'utf8')).replace(/^\uFEFF/, '')));
}
export async function localOnlyFetch(input, options = {}) {
  const target = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
  ensure(target.origin === ORIGIN && !target.username && !target.password, 'nonlocal_http_request_refused');
  return fetch(input, { ...options, redirect: 'error', signal: options.signal ?? AbortSignal.timeout(20000) });
}
const hash = value => createHash('sha256').update(value).digest('hex');
const claims = token => { try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')); } catch { throw new AcceptanceError('auth_token_contract_invalid'); } };
// GoTrue v2.199.0 parseJWTClaims rejects failed standard-claims validation
// with NewForbiddenError(ErrorCodeBadJWT), rather than PostgREST's HTTP 401.
// https://github.com/supabase/auth/blob/v2.199.0/internal/api/auth.go#L99-L125
export function authErrorCode(envelope) {
  return typeof envelope?.error_code === 'string' ? envelope.error_code : envelope?.code;
}
export function assertExpiredAuthRejection(status, code) {
  ensure(status === 403 && code === 'bad_jwt', 'expired_real_auth_identity_not_denied');
}
export async function runAcceptance(config) {
  verifyLocalMarker();
  const { createClient } = await import('@supabase/supabase-js');
  const clients = [];
  const client = key => { const value = createClient(ORIGIN, key, { global: { fetch: localOnlyFetch }, auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false } }); clients.push(value); return value; };
  const admin = client(config.serviceRoleKey);
  const report = { format: 'erpx_local_service_acceptance_v1', projectId: PROJECT, startedAt: new Date().toISOString(), passed: false, realGoTrueSessions: true, manuallyMintedTokens: false, externalProviderCalls: 0, hostedRequests: 0, credentialsSaved: false, checks: [], limitations: ['External AI/ZATCA provider transports are not invoked; their mocked unit tests are separate evidence.', 'Logout revokes refresh sessions; already issued access JWTs can remain valid until their real expiry.', 'Synthetic records remain in the owned local stack for integrated acceptance and recovery.'] };
  const runId = randomUUID();
  const fixture = { format: 'erpx_local_auth_fixture_ids_v1', projectId: PROJECT, runId, companies: {}, actors: {}, storageRecovery: null };
  const stage = async (name, work) => { const entry = { name, status: 'running', startedAt: new Date().toISOString() }; report.checks.push(entry); try { await work(); entry.status = 'passed'; console.log('PASS ' + name); } catch (error) { entry.status = 'failed'; throw error; } finally { entry.finishedAt = new Date().toISOString(); } };
  const ok = (result, code) => { if (result.error) { const fault = result.error; report.failureContext = { ...(Number.isInteger(fault.status) ? { httpStatus: fault.status } : {}), ...(/^[A-Za-z0-9_]{1,64}$/.test(fault.code || '') ? { code: fault.code } : {}), ...(/^[A-Za-z0-9_]{1,64}$/.test(fault.name || '') ? { kind: fault.name } : {}) }; } ensure(!result.error && result.data != null, code); return result.data; };
  const principals = {};
  const createUser = async (label, signup = false) => {
    const email = `local.${runId}.${label}@example.test`, password = randomBytes(32).toString('base64url');
    const api = client(config.anonKey);
    let user;
    if (signup) {
      const signed = await api.auth.signUp({ email, password, options: { data: { full_name: 'Synthetic local owner' } } });
      user = ok(signed, 'real_signup_failed').user;
      ensure(user?.id, 'real_signup_identity_missing');
      if (!user.email_confirmed_at) ok(await admin.auth.admin.updateUserById(user.id, { email_confirm: true }), 'synthetic_email_confirmation_failed');
    } else user = ok(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { role: 'owner', company_id: 'untrusted-metadata-only' } }), 'synthetic_auth_create_failed').user;
    const session = ok(await api.auth.signInWithPassword({ email, password }), 'real_password_login_failed').session;
    ensure(session?.user?.id === user.id && claims(session.access_token).role === 'authenticated', 'real_auth_session_mismatch');
    api.auth.startAutoRefresh();
    const actor = { api, id: user.id, originalAccessToken: session.access_token, originalRefreshToken: session.refresh_token };
    principals[label] = actor; fixture.actors[label] = { id: user.id };
    return actor;
  };
  const denied = result => !!result.error || (Array.isArray(result.data) && result.data.length === 0);
  const raw = async (path, actor, body, method = body === undefined ? 'GET' : 'POST') => {
    const session = actor ? ok(await actor.api.auth.getSession(), 'auth_session_unavailable').session : null;
    return localOnlyFetch(ORIGIN + path, { method, headers: { apikey: config.anonKey, ...(session ? { Authorization: 'Bearer ' + session.access_token } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  };
  try {
    await stage('actual_signup_login_and_company_registration', async () => {
      for (const name of ['a', 'b']) {
        const owner = await createUser(name + '_owner', true);
        const registered = ok(await owner.api.rpc('register_company_account', { p_company_name: 'LOCAL SYNTHETIC ' + runId + name, p_legal_name: '', p_tax_id: '', p_vat_number: '', p_business_sector: 'Synthetic acceptance', p_company_size: 'test', p_country: 'SA', p_city: 'Local', p_address: '', p_website: '', p_branch_name: 'Branch A', p_branch_code: 'A', p_subscription_plan: 'trial', p_billing_cycle: 'trial', p_max_branches: 2, p_max_users: 20, p_modules: ['finance', 'inventory', 'sales'], p_full_name: 'Synthetic Owner', p_job_title: '', p_mobile_number: '' }), 'company_registration_failed');
        ensure(registered.success === true && registered.user_id === owner.id, 'company_registration_identity_mismatch');
        const company = { id: registered.company_id, branch: registered.branch_id, warehouse: registered.warehouse_id };
        company.branchB = ok(await admin.from('branches').insert({ company_id: company.id, name: 'Branch B', code: 'B', status: 'active' }).select('id').single(), 'branch_fixture_failed').id;
        owner.company = company.id; owner.roleName = 'owner';
        const ownerRole = ok(await admin.from('roles').insert({ company_id: company.id, name: 'owner', permissions: { all: true }, status: 'active' }).select('id').single(), 'owner_role_fixture_failed').id;
        ok(await admin.from('users').update({ role_id: ownerRole, branch_id: null }).eq('id', owner.id).select('id').single(), 'owner_scope_fixture_failed');
        fixture.companies[name] = company;
      }
    });
    await stage('real_role_sessions_and_readonly_primary_access', async () => {
      const roles = { admin: { all: true }, accountant: { finance: true, documents: true }, branch_manager: { finance: true, inventory: true, documents: true }, cashier: { pos_access: true, pos: true }, inventory_staff: { inventory: true, documents: true }, viewer: { read: true, 'finance.read': true }, demoted: { all: true } };
      for (const [companyName, company] of Object.entries(fixture.companies)) {
        for (const [label, permissions] of Object.entries(roles)) {
          const name = label === 'demoted' ? 'manager' : label;
          let role = ok(await admin.from('roles').select('id').eq('company_id', company.id).eq('name', name), 'role_read_failed')[0];
          if (!role) role = ok(await admin.from('roles').insert({ company_id: company.id, name, permissions, status: 'active' }).select('id').single(), 'role_fixture_failed');
          const person = await createUser(companyName + '_' + label);
          person.roleId = role.id; person.roleName = name;
          person.company = company.id;
          ok(await admin.from('users').insert({ id: person.id, company_id: company.id, branch_id: ['admin', 'demoted'].includes(label) ? null : company.branch, role_id: role.id, email: `local.${runId}.${companyName}_${label}@example.test`, first_name: 'Synthetic', last_name: label, status: 'active' }).select('id').single(), 'erp_membership_fixture_failed');
          const returned = ok(await person.api.rpc('get_user_roles', { p_user_id: person.id }), 'self_roles_failed');
          ensure(returned.length === 1 && returned[0].role_name === name, 'primary_role_contract_mismatch');
          ensure(denied(await person.api.from('roles').insert({ company_id: company.id, name: 'forbidden_client_role' }).select('id')), 'client_role_mutation_not_denied');
        }
      }
      report.realSessionCount = Object.keys(principals).length;
    });
    await stage('metadata_escalation_and_cross_company_rest_rpc_denied', async () => {
      const unauthorized = await createUser('unauthorized');
      ensure(denied(await unauthorized.api.from('companies').select('id')), 'metadata_escalation_rest_not_denied');
      ensure(denied(await unauthorized.api.rpc('get_user_roles', { p_user_id: unauthorized.id })), 'metadata_escalation_rpc_not_denied');
      for (const person of Object.values(principals).filter(person => person.company === fixture.companies.a.id)) {
        const foreign = await person.api.from('companies').select('id').eq('id', fixture.companies.b.id);
        ensure(denied(foreign), 'cross_company_rest_not_denied');
        ensure(ok(await person.api.rpc('business_can_access', { p_company: fixture.companies.b.id, p_module: 'finance_journal', p_write: true }), 'permission_probe_failed') === false, 'cross_company_rpc_not_denied');
      }
    });
    await stage('actual_branch_rest_rpc_scope_on_owned_business_drafts', async () => {
      fixture.documents = {};
      for (const [name, company] of Object.entries(fixture.companies)) {
        const customer = ok(await admin.from('customers').insert({ company_id: company.id, customer_code: 'AUTH-' + runId, company_name: 'Synthetic security customer', status: 'active' }).select('id').single(), 'owned_customer_fixture_failed');
        const product = ok(await admin.from('products').insert({ company_id: company.id, sku: 'AUTH-' + runId, product_name: 'Synthetic security service', product_type: 'SERVICE', tracking_method: 'NONE', track_inventory: false, unit_price: 100, cost_price: 0, vat_rate: 15, is_active: true }).select('id').single(), 'owned_product_fixture_failed');
        const accountant = principals[name + '_accountant'];
        const draft = async () => ok(await accountant.api.rpc('save_invoice_draft', { p_company_id: company.id, p_customer_id: customer.id, p_items: [{ product_id: product.id, quantity: 1 }], p_due_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10), p_notes: 'Owned local authorization fixture', p_request_id: randomUUID() }), 'owned_business_draft_failed');
        const aRaw = await draft(); const a = { id: aRaw.invoice_id, invoice_number: aRaw.invoice_number };
        ok(await admin.from('users').update({ branch_id: company.branchB }).eq('id', accountant.id).select('id').single(), 'branch_fixture_switch_failed');
        const bRaw = await draft(); const b = { id: bRaw.invoice_id, invoice_number: bRaw.invoice_number };
        ok(await admin.from('users').update({ branch_id: company.branch }).eq('id', accountant.id).select('id').single(), 'branch_fixture_restore_failed');
        fixture.documents[name] = { a: { id: a.id, number: a.invoice_number }, b: { id: b.id, number: b.invoice_number } };
        ensure(ok(await accountant.api.from('invoices').select('id').eq('id', a.id), 'own_branch_rest_read_failed').length === 1, 'own_branch_rest_unavailable');
        ensure(denied(await accountant.api.from('invoices').select('id').eq('id', b.id)), 'foreign_branch_rest_not_denied');
        ensure(denied(await accountant.api.from('invoice_lines').select('id').eq('invoice_id', b.id)), 'foreign_branch_line_rest_not_denied');
        ensure((await accountant.api.rpc('issue_invoice', { p_invoice_id: b.id })).error?.code === '42501', 'foreign_branch_issue_rpc_not_denied');
        ensure((await accountant.api.rpc('record_invoice_payment', { p_invoice_id: b.id, p_amount: 1, p_method: 'cash', p_reference: 'Denied', p_request_id: randomUUID() })).error?.code === '42501', 'foreign_branch_receipt_rpc_not_denied');
      }
    });
    await stage('actual_refresh_rotation_and_logout_refresh_revocation', async () => {
      const person = principals.a_viewer;
      const before = ok(await person.api.auth.getSession(), 'session_read_failed').session;
      const refreshed = ok(await person.api.auth.refreshSession(), 'actual_refresh_failed').session;
      ensure(refreshed?.user.id === person.id && refreshed.refresh_token !== before.refresh_token, 'refresh_rotation_not_observed');
      const refresh = refreshed.refresh_token;
      const loggedOut = await person.api.auth.signOut({ scope: 'global' }); ensure(!loggedOut.error, 'actual_logout_failed');
      ensure((await client(config.anonKey).auth.refreshSession({ refresh_token: refresh })).error, 'logged_out_refresh_not_revoked');
      // Re-login is unnecessary for later read-only role tests; Storage viewer
      // uses a separate active company B viewer where a token is needed.
    });
    await stage('demotion_revokes_writes_for_existing_real_auth_session', async () => {
      const person = principals.a_demoted;
      ensure(ok(await person.api.rpc('business_can_access', { p_company: person.company, p_module: 'finance_journal', p_write: true }), 'before_demotion_probe_failed') === true, 'pre_demotion_fixture_not_privileged');
      ok(await admin.from('users').update({ role_id: principals.a_viewer.roleId }).eq('id', person.id).select('id').single(), 'demotion_update_failed');
      ensure(ok(await person.api.rpc('business_can_access', { p_company: person.company, p_module: 'finance_journal', p_write: true }), 'after_demotion_probe_failed') === false, 'demoted_session_retains_write_access');
      person.roleName = 'viewer';
      const roles = ok(await person.api.rpc('get_user_roles', { p_user_id: person.id }), 'after_demotion_roles_failed');
      ensure(roles.length === 1 && roles[0].role_name === 'viewer', 'demoted_session_retains_primary_role');
      const forbidden = await person.api.rpc('save_business_account', { p_company_id: person.company, p_id: null, p_code: 'FORBIDDEN', p_name: 'Denied', p_type: 'asset', p_active: true });
      ensure(forbidden.error?.code === '42501', 'demoted_rpc_mutation_not_denied');
    });
    await stage('actual_private_storage_bytes_signed_url_and_isolation', async () => {
      const company = fixture.companies.a;
      const uploader = principals.a_branch_manager;
      const object = `${company.id}/${company.branch}/${runId}.txt`;
      const bytes = Buffer.from('ERPX LOCAL SYNTHETIC STORAGE ' + runId);
      const bucket = ok(await admin.storage.getBucket(BUCKET), 'private_bucket_missing'); ensure(bucket.public === false, 'private_bucket_is_public');
      ok(await uploader.api.storage.from(BUCKET).upload(object, bytes, { contentType: 'text/plain', upsert: false }), 'authorized_storage_upload_failed');
      const downloaded = ok(await uploader.api.storage.from(BUCKET).download(object), 'authorized_storage_download_failed');
      ensure(hash(Buffer.from(await downloaded.arrayBuffer())) === hash(bytes), 'storage_bytes_mismatch');
      const listed = ok(await uploader.api.storage.from(BUCKET).list(`${company.id}/${company.branch}`), 'storage_metadata_list_failed');
      ensure(listed.some(item => item.name === runId + '.txt' && item.id), 'storage_metadata_missing');
      const signed = ok(await uploader.api.storage.from(BUCKET).createSignedUrl(object, 60), 'authorized_signed_url_failed');
      const signedResponse = await localOnlyFetch(signed.signedUrl); ensure(signedResponse.status === 200 && hash(Buffer.from(await signedResponse.arrayBuffer())) === hash(bytes), 'signed_url_bytes_mismatch');
      const foreign = principals.b_owner;
      ensure((await foreign.api.storage.from(BUCKET).download(object)).error, 'cross_company_storage_download_not_denied');
      ensure((await foreign.api.storage.from(BUCKET).createSignedUrl(object, 60)).error, 'cross_company_signed_url_not_denied');
      const branchBObject = `${company.id}/${company.branchB}/${runId}-branchb.txt`;
      ok(await principals.a_admin.api.storage.from(BUCKET).upload(branchBObject, bytes, { contentType: 'text/plain', upsert: false }), 'companywide_storage_fixture_failed');
      ensure((await uploader.api.storage.from(BUCKET).download(branchBObject)).error, 'cross_branch_storage_download_not_denied');
      ensure((await uploader.api.storage.from(BUCKET).createSignedUrl(branchBObject, 60)).error, 'cross_branch_signed_url_not_denied');
      const readonly = principals.a_demoted;
      const readonlyDownload = ok(await readonly.api.storage.from(BUCKET).download(object), 'readonly_storage_download_failed');
      ensure(hash(Buffer.from(await readonlyDownload.arrayBuffer())) === hash(bytes), 'readonly_storage_bytes_mismatch');
      ensure((await readonly.api.storage.from(BUCKET).upload(`${company.id}/${company.branch}/${runId}-readonly.txt`, bytes, { contentType: 'text/plain' })).error, 'readonly_storage_write_not_denied');
      const publicUrl = uploader.api.storage.from(BUCKET).getPublicUrl(object).data.publicUrl;
      ensure((await localOnlyFetch(publicUrl)).status !== 200, 'anonymous_private_download_not_denied');
      ok(await uploader.api.storage.from(BUCKET).remove([object]), 'authorized_storage_delete_failed');
      ensure((await uploader.api.storage.from(BUCKET).download(object)).error, 'deleted_storage_object_still_downloadable');
      fixture.storageRecovery = { bucket: BUCKET, key: branchBObject, sha256: hash(bytes), bytes: bytes.length };
      report.storage = { authorizedUpload: true, verifiedDownloadBytes: true, signedUrl: true, authorizedDeletion: true, crossCompanyDenied: true, crossBranchDenied: true, anonymousDenied: true, metadataVerified: true, recoveryObjectRetained: true };
    });
    await stage('actual_edge_authentication_and_input_boundaries_without_provider', async () => {
      let response = await raw('/functions/v1/ai/chat', null, { action: 'status' }); ensure(response.status === 401, 'edge_anonymous_ai_not_denied');
      response = await raw('/functions/v1/ai/chat', principals.unauthorized, { action: 'status' }); ensure(response.status === 403, 'edge_unowned_ai_not_denied');
      response = await raw('/functions/v1/ai/chat', principals.a_admin, { action: 'status', provider: 'openai' }); ensure(response.status === 400, 'edge_ai_override_not_denied');
      response = await raw('/functions/v1/ai/chat', principals.a_admin, { action: 'status' }); ensure(response.status === 200, 'edge_ai_status_failed');
      const status = await response.json(); ensure(status.configured === false && status.available === false && status.readOnly === true, 'external_provider_must_remain_unconfigured');
      response = await raw('/functions/v1/ai/chat', principals.a_admin, { message: 'Post a financial journal and approve payment' }); ensure(response.status === 503, 'unconfigured_provider_generation_not_blocked');
      response = await raw('/functions/v1/manage-users', principals.a_inventory_staff, { action: 'invite' }); ensure(response.status === 403, 'edge_user_admin_role_not_denied');
      response = await raw('/functions/v1/zatca', principals.a_accountant, { invoiceId: 'invalid-uuid' }); ensure(response.status === 400, 'edge_zatca_invalid_input_not_denied');
      response = await raw('/functions/v1/zatca', principals.a_accountant, { invoiceId: fixture.documents.a.b.id }); ensure(response.status === 404, 'edge_zatca_foreign_branch_not_denied');
      response = await raw('/functions/v1/zatca', principals.a_accountant, { invoiceId: fixture.documents.b.a.id }); ensure(response.status === 404, 'edge_zatca_foreign_company_not_denied');
      ok(await admin.from('roles').update({ status: 'inactive' }).eq('id', principals.a_accountant.roleId).select('id').single(), 'role_suspend_fixture_failed');
      response = await raw('/functions/v1/ai/chat', principals.a_accountant, { action: 'status' }); ensure(response.status === 403, 'inactive_edge_role_not_denied');
      ok(await admin.from('roles').update({ status: 'active' }).eq('id', principals.a_accountant.roleId).select('id').single(), 'role_restore_fixture_failed');
      ok(await admin.from('branches').update({ status: 'inactive' }).eq('id', fixture.companies.a.branch).select('id').single(), 'branch_suspend_fixture_failed');
      response = await raw('/functions/v1/ai/chat', principals.a_accountant, { action: 'status' }); ensure(response.status === 403, 'inactive_edge_branch_not_denied');
      ok(await admin.from('branches').update({ status: 'active' }).eq('id', fixture.companies.a.branch).select('id').single(), 'branch_restore_fixture_failed');
      report.edge = { realLocalRuntime: true, authentication: true, inputValidation: true, inactiveRoleDenied: true, inactiveBranchDenied: true, providerTransport: 'not_invoked' };
    });
    await stage('existing_native_ai_tools_real_auth_read_scope_and_write_tool_denials', async () => {
      const tokens = [];
      for (const [label, person] of Object.entries(principals)) {
        const session = ok(await person.api.auth.getSession(), 'native_tool_session_failed').session;
        if (!session) continue; // a_viewer was deliberately signed out above.
        const companyName = person.company === fixture.companies.a.id ? 'a' : 'b';
        const role = person.roleName || 'none';
        tokens.push({ label, token: session.access_token, company: person.company, role, allowed: ['owner','super_admin','admin','manager','accountant','developer','cashier'].includes(role), own: fixture.documents[companyName]?.a, otherBranch: fixture.documents[companyName]?.b, foreign: fixture.documents[companyName === 'a' ? 'b' : 'a']?.a });
      }
      const before = await admin.from('journal_entries').select('id', { count: 'exact', head: true }).in('company_id', Object.values(fixture.companies).map(value => value.id));
      ensure(!before.error, 'native_tool_write_invariant_read_failed');
      const binary = config.denoBinary || (process.platform === 'win32' ? 'C:/Users/LENOVO/AppData/Local/npm-cache/_npx/05b6ef7b13673c57/node_modules/deno/deno.exe' : 'deno');
      const result = await nativeToolProbe(binary, { apiUrl: ORIGIN, anonKey: config.anonKey, principals: tokens });
      const after = await admin.from('journal_entries').select('id', { count: 'exact', head: true }).in('company_id', Object.values(fixture.companies).map(value => value.id));
      ensure(!after.error && after.count === before.count, 'native_read_tool_changed_financial_records');
      report.nativeAiTools = result;
    });
    await stage('actual_issued_jwt_expiry_with_postgrest_clock_skew', async () => {
      const token = principals.unauthorized.originalAccessToken;
      const expires = Number(claims(token).exp) * 1000;
      const wait = Math.max(0, expires + 35000 - Date.now()); ensure(Number.isFinite(wait) && wait <= 180000, 'short_local_jwt_expiry_required');
      if (wait) console.log('INFO waiting_for_actual_issued_token_expiry');
      while (Date.now() < expires + 35000) await new Promise(resolve => setTimeout(resolve, Math.min(10000, expires + 35000 - Date.now())));
      const response = await localOnlyFetch(ORIGIN + '/rest/v1/companies?select=id', { headers: { apikey: config.anonKey, Authorization: 'Bearer ' + token } });
      report.expiry = { manuallyMinted: false, realIssuedTokenDenied: false, clockSkewMarginSeconds: 35, tokenExpiresAt: new Date(expires).toISOString(), checkedAt: new Date().toISOString(), postgrestStatus: response.status };
      ensure(response.status === 401, 'expired_real_jwt_not_denied');
      const user = await localOnlyFetch(ORIGIN + '/auth/v1/user', { headers: { apikey: config.anonKey, Authorization: 'Bearer ' + token } });
      report.expiry.authStatus = user.status;
      const rejection = await user.json().catch(() => null);
      // GoTrue's HTTPError has a numeric `code` (403) plus `error_code`;
      // newer response envelopes can use a string `code`. Never confuse them.
      const code = authErrorCode(rejection);
      if (typeof code === 'string' && /^[a-z_]{1,64}$/.test(code)) report.expiry.authErrorCode = code;
      assertExpiredAuthRejection(user.status, code);
      report.expiry.realIssuedTokenDenied = true;
    });
    report.realSessionCount = Object.keys(principals).length;
    report.passed = true;
  } catch (error) {
    report.failure = error instanceof AcceptanceError ? error.message : 'local_acceptance_failed_details_withheld';
  } finally {
    for (const api of clients) api.auth.stopAutoRefresh();
    report.finishedAt = new Date().toISOString();
    const directory = resolve(root, '.tmp/infrastructure'); await mkdir(directory, { recursive: true });
    await writeFile(resolve(directory, 'local-auth-storage-edge-report.json'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
    await writeFile(resolve(directory, 'local-auth-fixture-ids.json'), JSON.stringify(fixture, null, 2) + '\n', { mode: 0o600 });
  }
  return report;
}
export async function main(args = process.argv.slice(2)) {
  if (!args.length || (args.length === 1 && args[0] === '--plan')) { console.log(JSON.stringify({ mode: 'offline_plan', projectId: PROJECT, requiresDisposableMarker: true, realGoTrueRequired: true, manuallyMintedJwt: false, hostedRequests: false, externalProviderRequests: false, configRead: false, writesPerformed: false })); return; }
  ensure(args.length === 3 && args[0] === '--run' && args[1] === '--config', 'use_plan_or_run_explicit_config');
  const report = await runAcceptance(await loadRuntime(resolve(args[2])));
  console.log(JSON.stringify({ passed: report.passed, checks: report.checks.filter(check => check.status === 'passed').length, ...(report.failure ? { failure: report.failure } : {}), report: '.tmp/infrastructure/local-auth-storage-edge-report.json' }));
  if (!report.passed) process.exitCode = 1;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(JSON.stringify({ passed: false, failure: error instanceof AcceptanceError ? error.message : 'local_acceptance_failed_details_withheld' })); process.exitCode = 1; });
