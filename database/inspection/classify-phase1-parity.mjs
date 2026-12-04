import { readFile, writeFile } from 'node:fs/promises';

const [beforePath, currentPath, outputPath] = process.argv.slice(2);
if (!beforePath || !currentPath || !outputPath) {
  throw new Error('Usage: node database/inspection/classify-phase1-parity.mjs <before> <current> <output>');
}
const [before, current] = await Promise.all([beforePath, currentPath].map(async path => JSON.parse(await readFile(path, 'utf8'))));
if ([before, current].some(report => report.format !== 'erpx_schema_comparison_v1' || !report.observed_capture?.read_only)) {
  throw new Error('Expected read-only catalog comparison reports');
}

const categories = {
  A: 'EXPECTED_ENVIRONMENT_DIFFERENCE',
  B: 'MISSING_LOCAL_MIGRATION',
  C: 'MISSING_HOSTED_MIGRATION',
  D: 'SCHEMA_DRIFT',
  E: 'SECURITY_DRIFT',
  F: 'DEPRECATED_OBJECT',
  G: 'REQUIRES_OWNER_APPROVAL',
};

function structuralCategory(entry) {
  if (entry.kind === 'function' && entry.difference === 'extra_in_observed' &&
      entry.object === 'complete_pos_sale(p_company_id uuid, p_branch_id uuid, p_cashier_id uuid, p_shift_id uuid, p_payment_method text, p_items jsonb, p_customer_id uuid, p_discount_amount numeric, p_notes text)') return 'F';
  if (entry.kind === 'policy' || entry.fields?.some(field => ['rls_enabled', 'rls_forced', 'security_definer', 'config_keys', 'config_hash'].includes(field))) return 'E';
  if (entry.difference === 'changed') return 'D';
  return 'G';
}

const structural = current.differences.map(entry => ({
  kind: entry.kind, object: entry.object, direction: entry.difference,
  fields: entry.fields ?? [], category: structuralCategory(entry),
}));
const grantFields = [
  'schema_name', 'table_name', 'column_name', 'function_name', 'routine_name',
  'identity_arguments', 'object_name', 'name', 'privilege', 'grantee', 'grantable',
];
const grants = current.grant_differences.map(entry => ({
  kind: entry.kind, direction: entry.difference,
  grant: Object.fromEntries(grantFields.filter(field => Object.hasOwn(entry.grant, field)).map(field => [field, entry.grant[field]])),
  category: ['PUBLIC', 'anon', 'authenticated'].includes(entry.grant.grantee) ? 'E' : 'G',
}));
const totals = entries => Object.fromEntries(Object.keys(categories).map(category => [category, entries.filter(entry => entry.category === category).length]));
const manifest = {
  format: 'erpx_phase1b1_parity_manifest_v1',
  scope: 'public schema comparison. Separate reviews are required for Auth, Storage, effective role inheritance and Edge bundle parity.',
  capturedAt: current.observed_capture.captured_at,
  classificationNotes: [
    'Categories are triage dispositions. Security drift identifies differences in access controls, without asserting a bypass.',
    'G preserves unmatched objects and service grants pending dependency and ownership decisions. No automatic SQL is generated.',
    'A requires evidence of a platform-only difference. B and C require a confirmed migration mapping.',
  ],
  categories,
  before: before.summary, after: current.summary,
  totals: { structural: totals(structural), grants: totals(grants) },
  structural, grants,
};
const { resolve } = await import('node:path');
if ([beforePath, currentPath].some(path => resolve(path).toLowerCase() === resolve(outputPath).toLowerCase())) {
  throw new Error('Output must differ from both inputs');
}
await writeFile(outputPath, JSON.stringify(manifest, null, 2) + '\n');
