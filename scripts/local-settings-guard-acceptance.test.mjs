import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  exerciseSuspendedSettingsGuard,
  validateSettingsFixture,
  verifyGuardEvidence,
} from './local-settings-guard-acceptance.mjs';
import { PROJECT, ORIGIN } from './local-financial-acceptance.mjs';

const id = (number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const input = () => ({
  fixture: {
    format: 'erpx_local_financial_login_v1',
    projectId: PROJECT,
    apiUrl: ORIGIN,
    appUrl: 'http://127.0.0.1:5373',
    syntheticOnly: true,
    companyId: id(1),
    runId: id(2),
    ids: { actors: { admin: id(3) } },
    actors: {
      admin: {
        userId: id(3),
        email: 'mock-only@example.test',
        password: 'mock-only-password-never-used-in-a-network-call',
      },
    },
  },
  financial: {
    format: 'erpx_actual_local_financial_acceptance_v1',
    projectId: PROJECT,
    passed: true,
    ids: { companyId: id(1), actors: { admin: id(3) } },
  },
  closing: {
    format: 'erpx_actual_local_financial_close_v1',
    projectId: PROJECT,
    passed: true,
    companyId: id(1),
    fixtureRunId: id(2),
    originalPreCloseEvidencePreserved: true,
    before: { sourceHash: 'fixed-source-hash' },
    after: { sourceHash: 'fixed-source-hash', totalJournals: 8 },
  },
});
const validate = (value) => validateSettingsFixture(value.fixture, value.financial, value.closing);
const harness = (overrides = {}) => {
  const calls = [];
  return {
    calls,
    actions: {
      suspend: async () => {
        calls.push('suspend');
        return true;
      },
      invoke: async () => {
        calls.push('invoke');
        return { data: null, error: { code: '42501' } };
      },
      restore: async () => {
        calls.push('restore');
        return true;
      },
      verifyRestored: async () => {
        calls.push('independent-active');
        return true;
      },
      ...overrides,
    },
  };
};

test('default/explicit offline plan has no config read, Docker or network mutation', () => {
  for (const args of [[], ['--plan']]) {
    const result = JSON.parse(
      execFileSync(
        process.execPath,
        [fileURLToPath(new URL('./local-settings-guard-acceptance.mjs', import.meta.url)), ...args],
        { encoding: 'utf8', windowsHide: true },
      ),
    );
    assert.equal(result.mode, 'offline_plan');
    assert.equal(result.configRead, false);
    assert.equal(result.writesPerformed, false);
    assert.equal(result.financialSqlWrites, false);
    assert.equal(result.hostedRequests, false);
  }
});
test('unexpected arguments and nonpinned config fail before any file read', () => {
  for (const args of [
    ['--run', '--config', 'not-readable.private.json'],
    ['--run', '--config', 'not-readable.private.json', '--unsafe'],
  ]) {
    const result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL('./local-settings-guard-acceptance.mjs', import.meta.url)), ...args],
      { encoding: 'utf8', windowsHide: true },
    );
    assert.equal(result.status, 1);
    assert.match(JSON.parse(result.stderr.trim()).failure, /config/);
  }
});
test('only the sealed original company and matching passed source/close reports are accepted', () => {
  assert.equal(validate(input()).companyId, id(1));
  for (const change of [
    (value) => (value.fixture.apiUrl = 'https://hosted.example.test'),
    (value) => (value.fixture.syntheticOnly = false),
    (value) => (value.fixture.actors.admin.userId = id(4)),
    (value) => (value.financial.ids.companyId = id(4)),
    (value) => (value.closing.companyId = id(4)),
    (value) => (value.closing.fixtureRunId = id(4)),
    (value) => (value.closing.passed = false),
    (value) => (value.closing.after.sourceHash = 'changed'),
    (value) => (value.closing.after.totalJournals = 9),
  ]) {
    const value = input();
    change(value);
    assert.throws(() => validate(value));
  }
});
test('actual denied result restores active before returning success', async () => {
  const { actions, calls } = harness();
  assert.deepEqual(await exerciseSuspendedSettingsGuard(actions), {
    denied: true,
    sqlstate: '42501',
  });
  assert.deepEqual(calls, ['suspend', 'invoke', 'restore', 'independent-active']);
});
test('unexpected successful settings mutation still restores company then fails the guard', async () => {
  const { actions, calls } = harness({
    invoke: async () => ({ data: { id: id(1) }, error: null }),
  });
  await assert.rejects(exerciseSuspendedSettingsGuard(actions), /was_not_denied/);
  assert.deepEqual(calls, ['suspend', 'restore', 'independent-active']);
});
test('transport uncertainty while suspending requires finally restoration without invoking RPC', async () => {
  const { actions, calls } = harness({
    suspend: async () => {
      calls.push('uncertain-suspend');
      throw new Error('mock transport uncertainty');
    },
  });
  await assert.rejects(exerciseSuspendedSettingsGuard(actions), /uncertainty/);
  assert.deepEqual(calls, ['uncertain-suspend', 'restore', 'independent-active']);
});
test('RPC transport failure cannot skip restoration', async () => {
  const { actions, calls } = harness({
    invoke: async () => {
      throw new Error('mock unavailable');
    },
  });
  await assert.rejects(exerciseSuspendedSettingsGuard(actions), /unavailable/);
  assert.deepEqual(calls, ['suspend', 'restore', 'independent-active']);
});
test('wrong suspension result cannot authorize the settings call', async () => {
  const { actions, calls } = harness({ suspend: async () => false });
  await assert.rejects(exerciseSuspendedSettingsGuard(actions), /exact_synthetic/);
  assert.deepEqual(calls, ['restore', 'independent-active']);
});
test('missing/uncertain restore or failed independent verification is a critical failure', async () => {
  for (const overrides of [{ restore: async () => false }, { verifyRestored: async () => false }])
    await assert.rejects(exerciseSuspendedSettingsGuard(harness(overrides).actions), /critical_/);
});
test('no name/business field, settings audit or financial fact changes can be hidden', () => {
  const before = {
    company: { status: 'active' },
    companyHash: 'company',
    settingsEvents: 2,
    journalCount: 8,
    journalHash: 'journals',
    inventoryHash: 'inventory',
    invoiceHash: 'invoices',
    paymentHash: 'payments',
  };
  assert.equal(verifyGuardEvidence(before, structuredClone(before)), true);
  for (const key of Object.keys(before).filter((key) => key !== 'company'))
    assert.throws(() => verifyGuardEvidence(before, { ...before, [key]: 'changed' }));
  assert.throws(() => verifyGuardEvidence(before, { ...before, company: { status: 'suspended' } }));
});
