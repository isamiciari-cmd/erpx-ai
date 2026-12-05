import { test } from 'node:test';
import assert from 'node:assert/strict';
import { main, validateRuntime, verifyLocalMarker, localOnlyFetch, PROJECT, ORIGIN } from './local-supabase-acceptance.mjs';
const valid = () => ({ projectId: PROJECT, apiUrl: ORIGIN, databaseUrl: 'postgresql://postgres:synthetic@127.0.0.1:56322/postgres', anonKey: 'local-anon-synthetic-placeholder-not-a-real-key', serviceRoleKey: 'local-service-synthetic-placeholder-not-a-real-key' });
test('accepts only pinned local API, database and project identity', () => {
  assert.equal(validateRuntime(valid()).projectId, PROJECT);
  for (const change of [{ projectId: 'production' }, { apiUrl: 'https://hosted.supabase.co' }, { apiUrl: 'http://localhost:56321' }, { databaseUrl: 'postgresql://postgres:synthetic@hosted.example:56322/postgres' }, { databaseUrl: 'postgresql://postgres:synthetic@127.0.0.1:54322/postgres' }, { serviceRoleKey: '' }]) assert.throws(() => validateRuntime({ ...valid(), ...change }));
});
test('requires the exact running owned database container and disposable marker', () => {
  const calls = [];
  verifyLocalMarker((binary, args) => { calls.push([binary,args]); return args[0] === 'inspect' ? `/supabase_db_${PROJECT}|true\n` : `${PROJECT}|true\n`; });
  assert.equal(calls.length, 2); assert.equal(calls[1][1].includes('psql'), true);
  assert.throws(() => verifyLocalMarker(() => `/supabase_db_${PROJECT}|false`));
  assert.throws(() => verifyLocalMarker((_, args) => args[0] === 'inspect' ? `/supabase_db_${PROJECT}|true` : `${PROJECT}|false`));
});
test('the default plan does not inspect containers, read private config or perform writes', async () => {
  const output = []; const log = console.log; console.log = value => output.push(JSON.parse(value));
  try { await main([]); } finally { console.log = log; }
  assert.equal(output[0].mode, 'offline_plan'); assert.equal(output[0].configRead, false); assert.equal(output[0].writesPerformed, false); assert.equal(output[0].manuallyMintedJwt, false);
});
test('refuses external, alternate-port and credential-bearing HTTP targets before fetch', async () => {
  const original = globalThis.fetch; let called = false;
  globalThis.fetch = async () => { called = true; throw new Error('network must not run'); };
  try { for(const url of ['https://hosted.supabase.co/auth/v1/signup', 'http://127.0.0.1:54321/auth/v1/signup', 'http://user:password@127.0.0.1:56321/auth/v1/signup']) await assert.rejects(localOnlyFetch(url)); } finally { globalThis.fetch = original; }
  assert.equal(called,false);
});
