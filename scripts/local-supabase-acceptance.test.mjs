import { test } from 'node:test';
import assert from 'node:assert/strict';
import { main, validateRuntime, verifyLocalMarker, validateOwnedContainers, localOnlyFetch, authErrorCode, assertExpiredAuthRejection, PROJECT, ORIGIN } from './local-supabase-acceptance.mjs';
const valid = () => ({ projectId: PROJECT, apiUrl: ORIGIN, databaseUrl: 'postgresql://postgres:synthetic@127.0.0.1:56322/postgres', anonKey: 'local-anon-synthetic-placeholder-not-a-real-key', serviceRoleKey: 'local-service-synthetic-placeholder-not-a-real-key' });
test('accepts only pinned local API, database and project identity', () => {
  assert.equal(validateRuntime(valid()).projectId, PROJECT);
  for (const change of [{ projectId: 'production' }, { apiUrl: 'https://hosted.supabase.co' }, { apiUrl: 'http://localhost:56321' }, { databaseUrl: 'postgresql://postgres:synthetic@hosted.example:56322/postgres' }, { databaseUrl: 'postgresql://postgres:synthetic@127.0.0.1:54322/postgres' }, { serviceRoleKey: '' }]) assert.throws(() => validateRuntime({ ...valid(), ...change }));
});
const containers = () => [['db','5432/tcp','56322'],['kong','8000/tcp','56321']].map(([service,internal,external]) => ({Name:'/supabase_'+service+'_'+PROJECT,State:{Running:true},Config:{Labels:{'com.supabase.cli.project':PROJECT}},HostConfig:{PortBindings:{[internal]:[{HostIp:'127.0.0.1',HostPort:external}]}},NetworkSettings:{Networks:{'erpx-sprint2b-20261205':{}}}}));
test('requires exact owned database/API containers, loopback ports, network and disposable marker', () => {
  const calls = [];
  verifyLocalMarker((binary,args) => { calls.push([binary,args]);return args[0]==='inspect'?JSON.stringify(containers()):`${PROJECT}|true\n`; });
  assert.equal(calls.length,2);assert.equal(calls[1][1].includes('psql'),true);
  for(const alter of [value=>{value[0].Config.Labels['com.supabase.cli.project']='foreign';},value=>{value[0].State.Running=false;},value=>{value[0].HostConfig.PortBindings['5432/tcp'][0].HostIp='0.0.0.0';},value=>{value[1].HostConfig.PortBindings['8000/tcp'][0].HostPort='54321';},value=>{value[0].NetworkSettings.Networks={};}]) {const invalid=containers();alter(invalid);assert.throws(()=>validateOwnedContainers(invalid));}
  assert.throws(()=>verifyLocalMarker((_,args)=>args[0]==='inspect'?JSON.stringify(containers()):`${PROJECT}|false`));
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
test('expired Auth tokens require the documented forbidden bad_jwt rejection, never a success or generic failure', () => {
  assert.doesNotThrow(() => assertExpiredAuthRejection(403, 'bad_jwt'));
  for (const [status, code] of [[200, 'bad_jwt'], [401, 'bad_jwt'], [403, 'user_banned'], [500, 'bad_jwt'], [403, undefined]]) assert.throws(() => assertExpiredAuthRejection(status, code));
});
test('GoTrue numeric HTTP code cannot shadow the string error_code in an actual rejection envelope', () => {
  for (const envelope of [{ code: 403, error_code: 'bad_jwt', msg: 'intentionally not retained' }, { code: 'bad_jwt', message: 'intentionally not retained' }]) assertExpiredAuthRejection(403, authErrorCode(envelope));
  assert.throws(() => assertExpiredAuthRejection(403, authErrorCode({ code: 403 })));
});
