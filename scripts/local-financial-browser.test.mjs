import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { browserRequestAllowed } from './local-financial-browser.mjs';
const api = 'http://127.0.0.1:56321',
  app = 'http://127.0.0.1:5373',
  actor = { userId: 'synthetic-actor', email: 'synthetic@erpx-ai.com' },
  company = 'synthetic-browser-company';
test('browser default plan does not inspect config, connect services or mutate records', () => {
  const plan = JSON.parse(
    execFileSync(
      process.execPath,
      [fileURLToPath(new URL('./local-financial-browser.mjs', import.meta.url)), '--plan'],
      { encoding: 'utf8', windowsHide: true },
    ),
  );
  assert.equal(plan.mode, 'offline_plan');
  assert.equal(plan.configRead, false);
  assert.equal(plan.writesPerformed, false);
  assert.equal(plan.responseMocks, false);
  assert.equal(plan.existingScenarioFinancialWrites, false);
});
test('browser permits only fixture password/self-role requests and same-company native financial intent', () => {
  const allowed = (path, method, body, invoices = new Set()) =>
    browserRequestAllowed(api + path, method, body, actor, company, invoices);
  assert.equal(
    allowed('/auth/v1/token?grant_type=password', 'POST', {
      email: actor.email,
      password: 'synthetic',
    }),
    true,
  );
  assert.equal(
    allowed('/auth/v1/token?grant_type=password', 'POST', {
      email: 'someone-else@erpx-ai.com',
      password: 'synthetic',
    }),
    false,
  );
  assert.equal(allowed('/rest/v1/rpc/get_user_roles', 'POST', { p_user_id: actor.userId }), true);
  assert.equal(allowed('/rest/v1/rpc/get_user_permissions', 'POST', { p_user_id: 'other' }), false);
  assert.equal(
    allowed('/rest/v1/rpc/record_customer_receipt', 'POST', { p_company: company }),
    true,
  );
  assert.equal(
    allowed('/rest/v1/rpc/record_customer_receipt', 'POST', { p_company: 'original-scenario' }),
    false,
  );
  assert.equal(allowed('/rest/v1/rpc/save_invoice_draft', 'POST', { p_company_id: company }), true);
  assert.equal(
    allowed(
      '/rest/v1/rpc/issue_invoice',
      'POST',
      { p_invoice_id: 'observed' },
      new Set(['observed']),
    ),
    true,
  );
  assert.equal(
    allowed('/rest/v1/rpc/issue_invoice', 'POST', { p_invoice_id: 'unobserved' }),
    false,
  );
  for (const [path, method, body] of [
    ['/auth/v1/recover', 'POST', {}],
    ['/functions/v1/zatca', 'POST', {}],
    ['/rest/v1/journal_entries', 'POST', {}],
    ['/rest/v1/invoices', 'PATCH', {}],
    ['/rest/v1/rpc/post_financial_year_close', 'POST', { p_company: company }],
  ])
    assert.equal(allowed(path, method, body), false);
});
test('browser rejects hosted destinations/private artifacts while allowing Vite public source inside the worktree', () => {
  for (const url of [
    'https://hosted.supabase.co/rest/v1/users',
    app + '/.env',
    app + '/.tmp/infrastructure/local-runtime.private.json',
    app + '/@fs/C:/repo/.tmp/infrastructure/local-financial-login.private.dpapi',
  ])
    assert.equal(browserRequestAllowed(url, 'GET', undefined, actor, company), false);
  assert.equal(
    browserRequestAllowed(
      app + '/@fs/C:/repo/.tmp/phase1-integrated/node_modules/example/index.js',
      'GET',
      undefined,
      actor,
      company,
    ),
    true,
  );
  assert.equal(
    browserRequestAllowed(app + '/src/app/App.tsx', 'GET', undefined, actor, company),
    true,
  );
});
