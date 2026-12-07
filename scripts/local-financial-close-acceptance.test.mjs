import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  executeAnnualClose,
  validateCloseFixture,
  validateClosePrerequisites,
  verifyClosingSnapshot,
} from './local-financial-close-acceptance.mjs';
import { PROJECT, ORIGIN } from './local-financial-acceptance.mjs';

const id = (index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const accountKeys = [
  'bank',
  'receivables',
  'payables',
  'inventory',
  'input_vat',
  'output_vat',
  'revenue',
  'bank_fees',
  'capital',
  'retained_earnings',
  'customer_advances',
];
const expected = {
  bank: 10125,
  receivables: 0,
  payables: -1300,
  inventory: 2000,
  input_vat: 300,
  output_vat: -150,
  revenue: -1000,
  bank_fees: 25,
  capital: -10000,
  retained_earnings: 0,
  customer_advances: 0,
};
const fixture = () => ({
  format: 'erpx_local_financial_login_v1',
  projectId: PROJECT,
  apiUrl: ORIGIN,
  appUrl: 'http://127.0.0.1:5373',
  syntheticOnly: true,
  companyId: id(1),
  runId: id(2),
  actors: Object.fromEntries(
    ['admin', 'accountant', 'reviewer'].map((role, index) => [
      role,
      {
        userId: id(10 + index),
        email: role + '@erpx-ai.com',
        password: 'synthetic-credential-only-for-mocks-1234567890',
      },
    ]),
  ),
  ids: {
    actors: { admin: id(10), accountant: id(11), reviewer: id(12) },
    warehouseId: id(20),
    productId: id(21),
    invoiceId: id(22),
    bankAccountId: id(23),
    statementId: id(24),
    openingId: id(25),
    supplierBillId: id(26),
    supplierPaymentId: id(27),
    accounts: Object.fromEntries(accountKeys.map((key, index) => [key, id(100 + index)])),
  },
});
const controls = () =>
  Object.fromEntries(
    ['AR', 'AP', 'bank', 'inventory'].map((key) => [key, { ready: true, difference: 0 }]),
  );
const prerequisites = () => ({
  financial: {
    format: 'erpx_actual_local_financial_acceptance_v1',
    passed: true,
    projectId: PROJECT,
    ids: { companyId: id(1) },
    annualCloseDeferred: true,
    preClose: {
      businessDate: '2026-12-05',
      postedJournalCount: 7,
      trialBalance: { debit: 12450, credit: 12450 },
      balances: { ...expected },
      reconciliation: controls(),
    },
  },
  browser: { passed: true, projectId: PROJECT, companyId: id(1) },
  recovery: { passed: true, sourceProject: PROJECT, targetProject: 'erpx-ai-sprint2b-dr-20261205' },
  recoveryApplication: {
    format: 'erpx_local_recovery_application_v1',
    passed: true,
    sourceProject: PROJECT,
    targetProject: 'erpx-ai-sprint2b-dr-20261205',
    companyId: id(1),
    fixtureRunId: id(2),
  },
});
const checkpoint = () => ({
  startsOn: '2025-12-06',
  endsOn: '2026-12-05',
  requests: { prepare: id(200), post: id(201) },
});

test('offline default plan reads no private runtime or fixture and performs no writes', () => {
  const result = JSON.parse(
    execFileSync(
      process.execPath,
      [fileURLToPath(new URL('./local-financial-close-acceptance.mjs', import.meta.url)), '--plan'],
      { encoding: 'utf8', windowsHide: true },
    ),
  );
  assert.equal(result.mode, 'offline_plan');
  assert.equal(result.configRead, false);
  assert.equal(result.writesPerformed, false);
  assert.equal(result.financialSqlWrites, false);
  assert.equal(result.hostedRequests, false);
});
test('invalid or extra arguments are refused before opening a private file', () => {
  const result = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL('./local-financial-close-acceptance.mjs', import.meta.url)),
      '--run',
      '--config',
      'never-read.private.json',
      '--unsafe',
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stderr.trim()).failure, 'use_plan_or_explicit_run_config');
});
test('fixture requires the pinned origin, distinct verified identities and complete source IDs', () => {
  assert.equal(validateCloseFixture(fixture()).companyId, id(1));
  for (const change of [
    (value) => {
      value.apiUrl = 'https://hosted.example.test';
    },
    (value) => {
      value.syntheticOnly = false;
    },
    (value) => {
      value.actors.reviewer.userId = value.actors.accountant.userId;
    },
    (value) => {
      delete value.ids.statementId;
    },
  ]) {
    const value = fixture();
    change(value);
    assert.throws(() => validateCloseFixture(value));
  }
});
test('annual close refuses absent or mismatched browser and disaster recovery acceptance', () => {
  const input = prerequisites();
  validateClosePrerequisites(
    input.financial,
    input.browser,
    input.recovery,
    fixture(),
    input.recoveryApplication,
  );
  for (const mutate of [
    (value) => {
      value.browser.passed = false;
    },
    (value) => {
      value.recovery.passed = false;
    },
    (value) => {
      value.browser.companyId = id(999);
    },
    (value) => {
      value.recovery.sourceProject = 'other';
    },
    (value) => {
      value.financial.ids.companyId = id(999);
    },
  ]) {
    const value = prerequisites();
    mutate(value);
    assert.throws(() =>
      validateClosePrerequisites(
        value.financial,
        value.browser,
        value.recovery,
        fixture(),
        value.recoveryApplication,
      ),
    );
  }
});
test('the preserved pre-close scenario must still have seven journals and the exact balanced controls', () => {
  for (const mutate of [
    (value) => {
      value.preClose.postedJournalCount = 8;
    },
    (value) => {
      value.preClose.balances.bank = 1;
    },
    (value) => {
      value.preClose.trialBalance.credit = 1;
    },
    (value) => {
      value.preClose.reconciliation.bank.ready = false;
    },
  ]) {
    const input = prerequisites();
    mutate(input.financial);
    assert.throws(() =>
      validateClosePrerequisites(
        input.financial,
        input.browser,
        input.recovery,
        fixture(),
        input.recoveryApplication,
      ),
    );
  }
});
test('database-only recovery is insufficient until matching restored Auth/Storage application acceptance passes', () => {
  for (const change of [
    (value) => {
      value.passed = false;
    },
    (value) => {
      value.companyId = id(999);
    },
    (value) => {
      value.fixtureRunId = id(999);
    },
    (value) => {
      value.targetProject = PROJECT;
    },
  ]) {
    const input = prerequisites();
    change(input.recoveryApplication);
    assert.throws(
      () =>
        validateClosePrerequisites(
          input.financial,
          input.browser,
          input.recovery,
          fixture(),
          input.recoveryApplication,
        ),
      /passed_matching_restored_application_report_required/,
    );
  }
  const input = prerequisites();
  assert.throws(
    () =>
      validateClosePrerequisites(input.financial, input.browser, input.recovery, fixture(), null),
    /passed_matching_restored_application_report_required/,
  );
});
test('a separate actual UI company is accepted only with explicit original-source preservation evidence', () => {
  const input = prerequisites();
  input.browser.companyId = id(900);
  input.browser.sourceCompanyId = fixture().companyId;
  input.browser.sourceScenarioUnchanged = true;
  validateClosePrerequisites(
    input.financial,
    input.browser,
    input.recovery,
    fixture(),
    input.recoveryApplication,
  );
  input.browser.sourceScenarioUnchanged = false;
  assert.throws(() =>
    validateClosePrerequisites(
      input.financial,
      input.browser,
      input.recovery,
      fixture(),
      input.recoveryApplication,
    ),
  );
  input.browser.sourceScenarioUnchanged = true;
  input.browser.sourceCompanyId = id(901);
  assert.throws(() =>
    validateClosePrerequisites(
      input.financial,
      input.browser,
      input.recovery,
      fixture(),
      input.recoveryApplication,
    ),
  );
});

function mockNative(initial = {}) {
  const calls = [];
  let postings = 0;
  let state = {
    id: id(300),
    created_by: id(11),
    approved_by: null,
    status: 'draft',
    version: 1,
    journal_id: null,
    ...initial,
  };
  const rpc = async (actor, name, args) => {
    calls.push({ actor, name, args: structuredClone(args) });
    if (name === 'prepare_financial_year_close') {
      assert.equal(actor, 'accountant');
      return { ...state };
    }
    if (name === 'preview_financial_year_close')
      return {
        pending: 0,
        imbalanced: 0,
        period_result: 975,
        reconciliation: controls(),
        unchanged_since_review: true,
      };
    if (name === 'approve_financial_year_close') {
      assert.equal(actor, 'reviewer');
      assert.equal(args.p_version, state.version);
      state = { ...state, status: 'approved', approved_by: id(12), version: 2 };
      return { ...state };
    }
    if (name === 'post_financial_year_close') {
      assert.equal(actor, 'admin');
      assert.equal(args.p_version, 2);
      if (state.status !== 'posted') {
        postings++;
        state = { ...state, status: 'posted', version: 3, journal_id: id(301) };
      }
      return { ...state };
    }
    throw new Error('Unexpected mock RPC');
  };
  return {
    rpc,
    calls,
    get postings() {
      return postings;
    },
  };
}
test('mock contract uses real RPC signatures with separate actors and one conserved post request', async () => {
  const native = mockNative(),
    report = checkpoint(),
    saved = [];
  const result = await executeAnnualClose(native.rpc, fixture(), report, async () =>
    saved.push(structuredClone(report)),
  );
  assert.equal(result.status, 'posted');
  assert.equal(native.postings, 1);
  assert.equal(report.approvedVersion, 2);
  assert.equal(report.journalId, id(301));
  const posts = native.calls.filter((call) => call.name === 'post_financial_year_close');
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[0].args, posts[1].args);
  assert.equal(posts[0].args.p_request, id(201));
  assert.ok(saved.some((value) => value.approvedVersion === 2 && !value.journalId));
});
test('unknown-response resume uses the same owned request and saved approval version', async () => {
  const native = mockNative({
      status: 'posted',
      version: 3,
      approved_by: id(12),
      journal_id: id(301),
    }),
    report = { ...checkpoint(), closeId: id(300), approvedVersion: 2 };
  const result = await executeAnnualClose(native.rpc, fixture(), report, async () => {});
  assert.equal(result.journal_id, id(301));
  assert.equal(native.postings, 0);
  assert.equal(
    native.calls.filter((call) => call.name === 'approve_financial_year_close').length,
    0,
  );
});
test('a posted close with no owned approval checkpoint is refused instead of generating another close', async () => {
  const native = mockNative({
    status: 'posted',
    version: 3,
    approved_by: id(12),
    journal_id: id(301),
  });
  await assert.rejects(
    executeAnnualClose(native.rpc, fixture(), checkpoint(), async () => {}),
    /uncertain_close_requires_owned_checkpoint/,
  );
  assert.equal(native.calls.filter((call) => call.name === 'post_financial_year_close').length, 0);
});
test('a changed or unresolved preview prevents native annual posting', async () => {
  const native = mockNative();
  const rpc = async (actor, name, args) =>
    name === 'preview_financial_year_close'
      ? { pending: 1, imbalanced: 0, period_result: 975, reconciliation: controls() }
      : native.rpc(actor, name, args);
  await assert.rejects(
    executeAnnualClose(rpc, fixture(), checkpoint(), async () => {}),
    /close_preview_not_ready/,
  );
  assert.equal(native.postings, 0);
});
test('independent proof requires original sources unchanged, one journal/audit/lock and retained profit 975', () => {
  const before = { sourceHash: 'original-seven', balances: { ...expected } };
  const after = {
    sourceHash: 'original-seven',
    sourceJournals: 7,
    totalJournals: 8,
    closeJournals: 1,
    closeAudit: 1,
    periodLocked: true,
    inventoryQuantity: 10,
    invoiceDue: 0,
    statementStatus: 'approved',
    balances: { ...expected, revenue: 0, bank_fees: 0, retained_earnings: -975 },
    trialBalance: { debit: 12425, credit: 12425 },
  };
  assert.equal(verifyClosingSnapshot(after, before), true);
  for (const mutate of [
    (value) => {
      value.sourceHash = 'changed';
    },
    (value) => {
      value.closeAudit = 2;
    },
    (value) => {
      value.periodLocked = false;
    },
    (value) => {
      value.balances.retained_earnings = 975;
    },
    (value) => {
      value.inventoryQuantity = 9;
    },
  ]) {
    const value = structuredClone(after);
    mutate(value);
    assert.throws(() => verifyClosingSnapshot(value, before));
  }
});
