import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SOURCE,
  TARGET,
  RECOVERY,
  validateConfigPath,
  validateFinalPrerequisites,
  validateAnnualReplay,
  assertPostCloseSnapshot,
  postCloseSnapshot,
  replayExistingClose,
  assertReplayUnchanged,
} from './local-final-recovery-acceptance.mjs';
const id = (n) => String(n).padStart(8, '0') + '-1111-4111-8111-111111111111';
function data() {
  const actors = Object.fromEntries(
    ['admin', 'accountant', 'reviewer'].map((role, index) => [
      role,
      {
        userId: id(index + 2),
        email: 'synthetic-' + role + '@erpx-ai.com',
        password: 'x'.repeat(32),
      },
    ]),
  );
  const balances = {
    bank: 10125,
    receivables: 0,
    payables: -1300,
    inventory: 2000,
    input_vat: 300,
    output_vat: -150,
    revenue: 0,
    bank_fees: 0,
    capital: -10000,
    retained_earnings: -975,
    customer_advances: 0,
  };
  const ids = {
    companyId: id(1),
    actors: Object.fromEntries(Object.entries(actors).map(([key, value]) => [key, value.userId])),
    accounts: Object.fromEntries(Object.keys(balances).map((key, index) => [key, id(index + 20)])),
  };
  for (const [index, key] of [
    'warehouseId',
    'productId',
    'invoiceId',
    'bankAccountId',
    'statementId',
    'openingId',
    'supplierBillId',
    'supplierPaymentId',
  ].entries())
    ids[key] = id(index + 40);
  const fixture = {
    format: 'erpx_local_financial_login_v1',
    projectId: SOURCE,
    apiUrl: 'http://127.0.0.1:56321',
    appUrl: 'http://127.0.0.1:5373',
    syntheticOnly: true,
    companyId: ids.companyId,
    runId: id(7),
    actors,
    ids,
  };
  const after = {
    balances,
    sourceHash: 'a'.repeat(32),
    sourceJournals: 7,
    totalJournals: 8,
    closeJournals: 1,
    closeAudit: 1,
    periodLocked: true,
    trialBalance: { debit: 12425, credit: 12425 },
  };
  const annual = {
    format: 'erpx_actual_local_financial_close_v1',
    passed: true,
    projectId: SOURCE,
    companyId: fixture.companyId,
    fixtureRunId: fixture.runId,
    originalPreCloseEvidencePreserved: true,
    closeId: id(10),
    journalId: id(11),
    approvedVersion: 2,
    requests: { prepare: id(12), post: id(13) },
    endsOn: '2026-12-05',
    finishedAt: '2026-12-06T12:00:00Z',
    before: { sourceHash: 'a'.repeat(32), sourceJournals: 7 },
    after,
    retainedEarningsCredit: 975,
  };
  const restore = {
    format: 'erpx_local_recovery_report_v1',
    passed: true,
    sourceProject: SOURCE,
    targetProject: TARGET,
    restoredAt: '2026-12-06T13:00:00Z',
  };
  for (const key of [
    'authHashesMatched',
    'storageMetadataMatched',
    'storagePhysicalArchiveRestored',
    'allStorageFileHashesMatched',
    'catalogPoliciesGrantsMatched',
    'allApplicationSchemaSecurityMatched',
  ])
    restore[key] = true;
  const command = {
    kind: 'year_close_post',
    request_id: annual.requests.post,
    close: annual.closeId,
    version: annual.approvedVersion,
    result_id: annual.closeId,
  };
  const snapshot = {
    ...structuredClone(after),
    journalHash: 'b'.repeat(32),
    stockHash: 'c'.repeat(32),
    allJournals: 8,
    inventoryQuantity: 10,
    stockReceipts: 1,
    invoiceDue: 0,
    statementStatus: 'approved',
    closeRecord: {
      id: annual.closeId,
      status: 'posted',
      journal_id: annual.journalId,
      approved_by: actors.reviewer.userId,
      created_by: actors.accountant.userId,
    },
    migrations: { count: 35, finalSecurity: 1 },
    closeRequests: [command],
  };
  return { fixture, annual, restore, snapshot, command };
}
test('offline plan reads no configuration, sealed passwords, Docker or network', () => {
  const plan = JSON.parse(
    execFileSync(
      process.execPath,
      [fileURLToPath(new URL('./local-final-recovery-acceptance.mjs', import.meta.url)), '--plan'],
      { encoding: 'utf8', windowsHide: true },
    ),
  );
  assert.equal(plan.mode, 'offline_plan');
  assert.equal(plan.configRead, false);
  assert.equal(plan.writesPerformed, false);
  assert.equal(plan.newRequestGenerated, false);
  assert.equal(plan.apiOrigin, RECOVERY);
});
test('only the exact owned DR config path can be loaded', () => {
  const workspace = resolve('synthetic-workspace'),
    expected = resolve(workspace, '.tmp/infrastructure/recovery/local-runtime.private.json');
  assert.equal(validateConfigPath(expected, workspace), expected);
  for (const filename of [
    resolve(workspace, '.tmp/infrastructure/local-runtime.private.json'),
    resolve(workspace, '.tmp/infrastructure/recovery/final/local-runtime.private.json'),
    resolve(workspace, 'hosted.private.json'),
  ])
    assert.throws(() => validateConfigPath(filename, workspace));
});
test('final restore and annual evidence must identify the same original company and post-close baseline', () => {
  const { fixture, annual, restore } = data();
  assert.equal(validateFinalPrerequisites(restore, annual, fixture), annual.after);
  for (const change of [
    { passed: false },
    { sourceProject: TARGET },
    { targetProject: SOURCE },
    { authHashesMatched: false },
    { allStorageFileHashesMatched: false },
    { allApplicationSchemaSecurityMatched: false },
    { restoredAt: '2026-12-06T11:59:59Z' },
  ])
    assert.throws(() => validateFinalPrerequisites({ ...restore, ...change }, annual, fixture));
  for (const change of [
    { companyId: id(90) },
    { fixtureRunId: id(91) },
    { passed: false },
    { approvedVersion: 0 },
    { before: { ...annual.before, sourceHash: 'd'.repeat(32) } },
    { after: { ...annual.after, balances: { ...annual.after.balances, retained_earnings: 0 } } },
    { after: { ...annual.after, trialBalance: { debit: 12450, credit: 12450 } } },
  ])
    assert.throws(() => validateFinalPrerequisites(restore, { ...annual, ...change }, fixture));
});
test('replay binds exactly one completed existing request to its original close and approved version', () => {
  const { annual, command } = data();
  assert.deepEqual(validateAnnualReplay([command], annual), {
    p_company: annual.companyId,
    p_close: annual.closeId,
    p_version: 2,
    p_request: annual.requests.post,
  });
  for (const rows of [
    [],
    [command, command],
    [{ ...command, request_id: id(90) }],
    [{ ...command, version: 3 }],
    [{ ...command, result_id: id(91) }],
    [{ ...command, kind: 'opening_post' }],
    [{ ...command, close: id(92) }],
  ])
    assert.throws(() => validateAnnualReplay(rows, annual));
});
test('authenticated replay emits only the existing post intent and refuses an unrelated RPC result', async () => {
  const { annual, snapshot } = data(),
    calls = [];
  const rpc = async (name, args) => {
    calls.push({ name, args });
    return {
      error: null,
      data: { id: annual.closeId, status: 'posted', journal_id: annual.journalId },
    };
  };
  await replayExistingClose(rpc, snapshot, annual);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'post_financial_year_close');
  assert.equal(calls[0].args.p_request, annual.requests.post);
  assert.equal(calls[0].args.p_version, annual.approvedVersion);
  await assert.rejects(
    replayExistingClose(
      async () => ({ data: { id: id(90), status: 'posted', journal_id: annual.journalId } }),
      snapshot,
      annual,
    ),
  );
});
test('restored post-close snapshot fails closed for pre-close totals, extra journals, lost stock and history drift', () => {
  const { fixture, annual, snapshot } = data();
  assert.equal(assertPostCloseSnapshot(snapshot, annual, fixture), true);
  assert.throws(
    () => assertPostCloseSnapshot({ ...snapshot, trialBalance: undefined }, annual, fixture),
    /restored_postclose_trial_balance_mismatch/,
  );
  for (const change of [
    { sourceHash: 'd'.repeat(32) },
    { totalJournals: 9 },
    { allJournals: 9 },
    { closeAudit: 2 },
    { periodLocked: false },
    { inventoryQuantity: 11 },
    { stockReceipts: 2 },
    { invoiceDue: 1 },
    { balances: { ...snapshot.balances, revenue: -1000 } },
    { balances: { ...snapshot.balances, bank_fees: null } },
    { trialBalance: { debit: 12450, credit: 12450 } },
    { migrations: { count: 34, finalSecurity: 0 } },
  ])
    assert.throws(() => assertPostCloseSnapshot({ ...snapshot, ...change }, annual, fixture));
  assert.doesNotThrow(() => assertReplayUnchanged(snapshot, structuredClone(snapshot)));
  for (const change of [
    { stockHash: 'd'.repeat(32) },
    { journalHash: 'e'.repeat(32) },
    { totalJournals: 9 },
  ])
    assert.throws(() => assertReplayUnchanged(snapshot, { ...snapshot, ...change }));
});
test('independent SQL is DR-only and explicitly read-only; injected fixture identities never reach Docker', () => {
  const { fixture, annual, snapshot } = data();
  let calls = 0;
  const result = postCloseSnapshot(fixture, annual, (binary, args, options) => {
    calls++;
    assert.equal(binary, 'docker');
    assert.equal(args[2], 'supabase_db_' + TARGET);
    assert.match(options.input, /BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY/);
    assert.equal(
      /\b(?:INSERT|UPDATE|DELETE|ALTER|DROP|CREATE|COPY|CALL|GRANT|REVOKE)\b/i.test(options.input),
      false,
    );
    assert.match(options.input, /year_close_post/);
    assert.equal(options.input.includes('password'), false);
    return JSON.stringify(snapshot);
  });
  assert.equal(result.totalJournals, 8);
  assert.equal(calls, 1);
  assert.throws(() =>
    postCloseSnapshot({ ...fixture, companyId: "x';DELETE" }, annual, () => {
      throw Error('must not execute');
    }),
  );
  assert.equal(calls, 1);
});
