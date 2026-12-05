import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  CONTAINER,
  ORIGIN,
  PROJECT,
  independentSql,
  localOnlyFetch,
  readSealedLoginFixture,
  sealLoginFixture,
  validateRuntime,
  verifyLocalMarker,
} from './local-financial-acceptance.mjs';
const config = () => ({
  projectId: PROJECT,
  apiUrl: ORIGIN,
  databaseUrl: 'postgresql://postgres:synthetic@127.0.0.1:56322/postgres',
  dbContainer: CONTAINER,
  appUrl: 'http://127.0.0.1:5373',
  anonKey: 'synthetic-anon-key-12345678901234567890',
  serviceRoleKey: 'synthetic-service-key-12345678901234567890',
});
test('default plan performs no runtime, Docker, credentials or network work', () => {
  const output = JSON.parse(
    execFileSync(
      process.execPath,
      [fileURLToPath(new URL('./local-financial-acceptance.mjs', import.meta.url)), '--plan'],
      { encoding: 'utf8', windowsHide: true },
    ),
  );
  assert.equal(output.mode, 'offline_plan');
  assert.equal(output.configRead, false);
  assert.equal(output.writesPerformed, false);
  assert.equal(output.manuallyMintedTokens, false);
  assert.equal(output.financialSqlWrites, false);
});
test('runtime refuses hosted targets, alternative databases and wrong project identity', () => {
  assert.equal(validateRuntime(config()).projectId, PROJECT);
  for (const invalid of [
    { apiUrl: 'https://hosted.supabase.co' },
    { projectId: 'other' },
    { databaseUrl: 'postgresql://postgres@localhost:5432/postgres' },
    { databaseUrl: 'postgresql://postgres@127.0.0.1:56322/other' },
    { dbContainer: 'other' },
    { appUrl: 'https://production.example.test' },
    { anonKey: 'short' },
  ])
    assert.throws(() => validateRuntime({ ...config(), ...invalid }));
});
test('Docker label, loopback port binding and independent synthetic database marker all must match', () => {
  const state = `/${CONTAINER}|true|${PROJECT}|${JSON.stringify({ '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '56322' }] })}`;
  let calls = 0;
  verifyLocalMarker(() => (++calls === 1 ? state : PROJECT + '|true'));
  assert.equal(calls, 2);
  for (const invalid of [
    state.replace(PROJECT + '|{', 'other|{'),
    state.replace('127.0.0.1', '0.0.0.0'),
    state.replace('56322', '5432'),
    state.replace('|true|', '|false|'),
  ])
    assert.throws(() => verifyLocalMarker(() => invalid));
  calls = 0;
  assert.throws(() => verifyLocalMarker(() => (++calls === 1 ? state : PROJECT + '|false')));
});
test('HTTP transport pins exact loopback origin and refuses redirects', async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (...args) => {
    calls.push(args);
    return new Response('{}');
  };
  try {
    for (const url of [
      'https://hosted.supabase.co/auth/v1/user',
      'http://127.0.0.1:56322/',
      'http://localhost:56321/',
      'http://user:password@127.0.0.1:56321/',
    ])
      await assert.rejects(localOnlyFetch(url));
    assert.equal(calls.length, 0);
    await localOnlyFetch(ORIGIN + '/rest/v1/rpc/financial_workspace', {
      method: 'POST',
      redirect: 'follow',
    });
    assert.equal(calls[0][1].redirect, 'error');
  } finally {
    globalThis.fetch = original;
  }
});
test('independent SQL evidence cannot perform writes or inject a second statement', () => {
  let calls = 0;
  assert.equal(
    independentSql('SELECT 1', (_file, args) => {
      calls++;
      assert.equal(args.at(-1), 'BEGIN READ ONLY;SELECT 1;ROLLBACK');
      return '1';
    }),
    '1',
  );
  for (const sql of [
    'INSERT INTO public.journal_entries DEFAULT VALUES',
    'SELECT 1; DELETE FROM public.invoices',
    'WITH x AS (DELETE FROM public.users RETURNING *) SELECT * FROM x',
  ])
    assert.throws(() =>
      independentSql(sql, () => {
        calls++;
        return '';
      }),
    );
  assert.equal(calls, 1);
});
test(
  'sealed fixture uses DPAPI stdin and owner/SYSTEM ACL without plaintext arguments',
  { skip: process.platform !== 'win32' },
  () => {
    const password = 'synthetic-test-value-only';
    let seen;
    sealLoginFixture(
      'C:\\synthetic\\local-financial-login.private.dpapi',
      { password },
      (file, args, options) => {
        seen = { file, args, options };
        return '';
      },
    );
    assert.equal(seen.file, 'powershell.exe');
    assert.equal(
      seen.args.some((value) => value.includes(password)),
      false,
    );
    assert.equal(JSON.parse(seen.options.input).payload.password, password);
    assert.match(seen.args.at(-1), /ProtectedData\]::Protect/);
  assert.match(seen.args.at(-1), /icacls\.exe/);
  assert.match(seen.args.at(-1), /\/inheritance:r/);
  assert.match(seen.args.at(-1), /\[IO.File\]::Replace/);
    assert.match(seen.args.at(-1), /S-1-5-18/);
    const payload = {
      projectId: PROJECT,
      apiUrl: ORIGIN,
      companyId: '11111111-1111-4111-8111-111111111111',
      syntheticOnly: true,
    };
    assert.deepEqual(
      readSealedLoginFixture('C:\\synthetic\\local-financial-login.private.dpapi', () =>
        JSON.stringify(payload),
      ),
      payload,
    );
    assert.throws(() =>
      readSealedLoginFixture('C:\\synthetic\\plaintext.json', () => JSON.stringify(payload)),
    );
  },
);
