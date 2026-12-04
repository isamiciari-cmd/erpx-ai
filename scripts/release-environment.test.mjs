import assert from 'node:assert/strict';
import test from 'node:test';
import { validateReleaseEnvironment } from './release-environment.mjs';

const live = 'svxmlejmhlocsjjtftxd';
const staging = 'abcdefghijklmnopqrst';
const token = (role, ref) => 'test.' + Buffer.from(JSON.stringify({ role, ref })).toString('base64url') + '.fixture';
const env = (ref, key = token('anon', ref)) => ({
  VITE_SUPABASE_URL: `https://${ref}.supabase.co`,
  VITE_SUPABASE_ANON_KEY: key,
});

test('accepts each selected target with matching anonymous configuration', () => {
  validateReleaseEnvironment(env(live), 'production', live);
  validateReleaseEnvironment(env(staging), 'staging', staging);
});

test('rejects mismatching projects, demo mode and private credentials', () => {
  assert.throws(() => validateReleaseEnvironment(env(live), 'staging', live), /environment/);
  assert.throws(() => validateReleaseEnvironment(env(staging), 'production', live), /URL/);
  assert.throws(() => validateReleaseEnvironment({ ...env(live), VITE_DEMO_MODE: 'true' }, 'production', live), /demo/);
  assert.throws(() => validateReleaseEnvironment(env(live, token('service_role', live)), 'production', live), /Private/);
  assert.throws(() => validateReleaseEnvironment(env(live, token('anon', staging)), 'production', live), /Private/);
});
