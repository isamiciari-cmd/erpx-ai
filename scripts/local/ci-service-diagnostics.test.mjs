import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { PROJECT, main, validateContainers, collectDiagnostics, secretValues, redact, classify, extractErrors, annotation } from './ci-service-diagnostics.mjs';

const workspace = resolve('synthetic-ci-worktree');
const rows = () => ['auth', 'db'].map(service => ({ Name: '/supabase_' + service + '_' + PROJECT, State: { Running: true }, Config: { Labels: { 'com.supabase.cli.project': PROJECT, 'com.supabase.cli.workdir': workspace }, Env: ['GOTRUE_JWT_SECRET=private-local-jwt-secret', 'DATABASE_URL=postgresql://user:private-db-password@db/postgres'] }, NetworkSettings: { Networks: { 'erpx-sprint2b-20261205': {} } }, HostConfig: { PortBindings: service === 'db' ? { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '56322' }] } : {} } }));
const fakeRun = marker => (_binary, args) => args[0] === 'context' ? JSON.stringify([{ Endpoints: { docker: { Host: process.platform === 'win32' ? 'npipe:////./pipe/dockerDesktopLinuxEngine' : 'unix:///var/run/docker.sock' } } }]) : args[0] === 'inspect' ? JSON.stringify(rows()) : marker;

test('default plan performs no Docker, config, log or output-file I/O', async () => {
  const values = [], log = console.log; console.log = value => values.push(JSON.parse(value));
  try { await main([], { run() { throw Error('no I/O'); }, logs() { throw Error('no I/O'); }, write() { throw Error('no I/O'); } }); } finally { console.log = log; }
  assert.equal(values[0].mode, 'offline_plan'); assert.equal(values[0].dockerRead, false); assert.equal(values[0].writesPerformed, false);
});
test('container proof rejects foreign project/worktree/network, stopped containers and external/alternate DB bindings', () => {
  validateContainers(rows(), workspace);
  for (const alter of [r => r[0].Config.Labels['com.supabase.cli.project'] = 'foreign', r => r[1].Config.Labels['com.supabase.cli.workdir'] = resolve('foreign'), r => r[0].State.Running = false, r => r[0].NetworkSettings.Networks = {}, r => r[1].HostConfig.PortBindings['5432/tcp'][0].HostIp = '0.0.0.0', r => r[1].HostConfig.PortBindings['5432/tcp'][0].HostPort = '54322']) { const invalid = rows(); alter(invalid); assert.throws(() => validateContainers(invalid, workspace)); }
});
test('missing synthetic marker prevents any log read or output write', async () => {
  let reads = 0, writes = 0;
  await assert.rejects(collectDiagnostics({ run: fakeRun(PROJECT + '|false'), workspace, logs() { reads++; }, write() { writes++; } }));
  assert.equal(reads, 0); assert.equal(writes, 0);
});
test('redaction removes environment values, credentials and identifiers while retaining SQLSTATE and object names', () => {
  const secret = secretValues(rows());
  const token = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_AaBbCcDd';
  const original = 'ERROR permission denied for schema auth function get_user_roles SQLSTATE 42501 private-local-jwt-secret postgresql://other:password@localhost/db test@example.test 11111111-1111-4111-8111-111111111111 ' + 'a'.repeat(40) + ' sb_secret_longvalue eyJabc.abc123.xyz456 ' + token;
  const safe = redact(original, secret);
  for (const value of ['private-local-jwt-secret', 'other:password', 'test@example.test', '11111111-1111', 'a'.repeat(40), 'sb_secret_longvalue', 'eyJabc.abc123.xyz456', token]) assert.equal(safe.includes(value), false);
  assert.match(safe, /schema auth function get_user_roles SQLSTATE 42501/);
});
test('extracts error fields only and suppresses SQL COPY, statements, row details and unrelated JSON data', () => {
  const logs = [JSON.stringify({ level: 'info', msg: 'normal request', password: 'do not output' }), JSON.stringify({ level: 'error', msg: 'Database error saving new user', error: 'ERROR: relation auth.identities does not exist (SQLSTATE 42P01)', request_body: 'private body' }), 'STATEMENT: INSERT INTO auth.users VALUES (secret);', 'DETAIL: Failing row contains (secret);', 'COPY auth.users FROM stdin;', 'FATAL: password authentication failed for role supabase_auth_admin'].join('\n');
  const result = extractErrors('auth', logs);
  assert.equal(result.length, 3); assert.equal(result.some(entry => entry.sqlstate === '42P01' && entry.category === 'schema'), true);
  for (const entry of result) assert.equal(/private body|normal request|VALUES|COPY|Failing row|do not output/.test(entry.message), false);
});
test('classifies SQLSTATE database failures without weakening or retrying the failed Auth operation', () => {
  for (const [state, category] of [['08006', 'database_connection'], ['42P01', 'schema'], ['42501', 'privilege'], ['23505', 'constraint'], ['XX000', 'other']]) assert.equal(classify('database error', state), category);
  assert.equal(classify('connection reset by peer'), 'database_connection');
});
test('collects only proven Auth/DB logs, caps eight 300-character entries and never emits raw environment', async () => {
  const calls = []; let saved;
  const report = await collectDiagnostics({ run: fakeRun(PROJECT + '|true'), workspace, logs(name) { calls.push(name); return Array.from({ length: 12 }, (_, i) => 'ERROR: failure ' + i + ' ' + 'x'.repeat(400)).join('\n'); }, write(value) { saved = value; } });
  assert.equal(calls.length, 2); assert.equal(calls.every(name => /^supabase_(auth|db)_/.test(name)), true); assert.equal(report.entries.length, 8); assert.equal(report.entries.every(entry => entry.message.length <= 300), true); assert.equal(report.truncated, true); assert.equal(saved.rawLogsSaved, false); assert.equal(JSON.stringify(saved).includes('private-local-jwt-secret'), false);
  assert.equal(report.entries.filter(entry => entry.service === 'auth').length, 4);
  assert.equal(report.entries.filter(entry => entry.service === 'db').length, 4);
});
test('GitHub notice annotation escapes percent and line breaks to prevent command injection', () => {
  const value = annotation({ service: 'auth', category: 'schema', sqlstate: '42P01', message: '100%\r\n::error::injected' });
  assert.equal(value.includes('\n'), false); assert.equal(value.includes('\r'), false); assert.match(value, /100%25%0D%0A::error::injected/); assert.equal(value.startsWith('::notice '), true);
});
