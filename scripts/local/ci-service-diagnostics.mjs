/** Failure diagnostics only. Default plan performs no I/O. Never retries Auth. */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, lstat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT = 'erpx-ai-sprint2b-20261205';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const network = 'erpx-sprint2b-20261205';
const names = ['auth', 'db'].map(service => 'supabase_' + service + '_' + PROJECT);
const sensitive = /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTHORIZATION|DATABASE_URL|DB_URL/i;
class DiagnosticError extends Error {}
const require = (value, code) => { if (!value) throw new DiagnosticError(code); };
const comparable = value => process.platform === 'win32' ? resolve(value).toLowerCase() : resolve(value);
function dockerOptions() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (sensitive.test(key) || key === 'DOCKER_HOST') delete env[key];
  env.DOCKER_CONTEXT = process.platform === 'win32' ? 'desktop-linux' : 'default';
  return { env, encoding: 'utf8', windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], timeout: 20000, maxBuffer: 1048576 };
}
export function validateContainers(rows, workspace = root) {
  require(Array.isArray(rows) && rows.length === 2, 'diagnostic_owned_containers_required');
  for (const name of names) {
    const row = rows.find(item => item.Name === '/' + name), labels = row?.Config?.Labels;
    require(row?.State?.Running === true && labels?.['com.supabase.cli.project'] === PROJECT && typeof labels?.['com.supabase.cli.workdir'] === 'string' && comparable(labels['com.supabase.cli.workdir']) === comparable(workspace), 'diagnostic_container_identity_rejected');
    require(Object.hasOwn(row.NetworkSettings?.Networks || {}, network), 'diagnostic_container_network_rejected');
    const bindings = row.HostConfig?.PortBindings || {};
    require(Object.values(bindings).every(entries => Array.isArray(entries) && entries.every(entry => entry?.HostIp === '127.0.0.1')), 'diagnostic_nonloopback_binding_rejected');
    if (name.includes('_db_')) require(bindings['5432/tcp']?.length === 1 && bindings['5432/tcp'][0].HostPort === '56322', 'diagnostic_database_port_rejected');
    require(Array.isArray(row.Config.Env) && row.Config.Env.every(value => typeof value === 'string'), 'diagnostic_container_environment_invalid');
  }
  return rows;
}
export function verifyTarget(run = execFileSync, workspace = root) {
  const options = dockerOptions();
  const context = JSON.parse(run('docker', ['context', 'inspect', options.env.DOCKER_CONTEXT], options));
  require(context.length === 1 && context[0]?.Endpoints?.docker?.Host === (process.platform === 'win32' ? 'npipe:////./pipe/dockerDesktopLinuxEngine' : 'unix:///var/run/docker.sock'), 'diagnostic_nonlocal_engine_rejected');
  const rows = validateContainers(JSON.parse(run('docker', ['inspect', ...names], options)), workspace);
  const marker = run('docker', ['exec', names[1], 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', "BEGIN READ ONLY; SELECT project_id||'|'||synthetic_only::text FROM private.erpx_local_environment WHERE singleton; COMMIT;"], options).trim();
  require(marker === PROJECT + '|true', 'diagnostic_synthetic_marker_required');
  return rows;
}
export function secretValues(rows) {
  const values = [];
  for (const row of rows) for (const entry of row.Config.Env) {
    const at = entry.indexOf('=');
    if (at > 0 && sensitive.test(entry.slice(0, at)) && entry.length - at > 4) values.push(entry.slice(at + 1));
  }
  return [...new Set(values)].sort((a, b) => b.length - a.length);
}
export function redact(value, known = []) {
  let text = String(value);
  for (const secret of known) if (secret.length >= 4) text = text.split(secret).join('[redacted]');
  text = text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[JWT redacted]')
    .replace(/sb_(?:secret|publishable)_[A-Za-z0-9_-]+|github_pat_[A-Za-z0-9_]+|gh[pousr]_[A-Za-z0-9_]+/g, '[key redacted]')
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1[credentials redacted]@')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email redacted]')
    .replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, '[UUID redacted]')
    .replace(/\b[0-9a-f]{32,}\b/gi, '[hex redacted]')
    .replace(/\b[A-Za-z0-9_-]{43,}\b/g, token => /[A-Z]/.test(token) && /[a-z]/.test(token) && /[0-9]/.test(token) && new Set(token).size >= 10 ? '[token redacted]' : token)
    .replace(/((?:authorization|api[_-]?key|password|secret|token)\s*[=:]\s*)(?:Bearer\s+)?[^\s,;]+/gi, '$1[redacted]');
  // Keep the error and SQLSTATE, never a failing row or executable SQL text.
  return text.replace(/\b(?:DETAIL|STATEMENT|QUERY)\s*:[\s\S]*/i, ' [database detail withheld]')
    .replace(/\bFailing row contains[\s\S]*/i, '[row withheld]')
    .replace(/\b(?:COPY\s|INSERT\s+INTO\s|UPDATE\s+\S+\s+SET\s|DELETE\s+FROM\s|SELECT\s|VALUES\s*\()[\s\S]*/i, '[SQL withheld]');
}
export function classify(text, state) {
  if (state?.startsWith('08') || /connection (?:refused|reset|closed|failed)|broken pipe|bad connection|connect to (?:database|server)|dial tcp/i.test(text)) return 'database_connection';
  if (['42P01', '42703', '42883', '3F000'].includes(state) || /(?:relation|column|function|schema).*(?:does not exist|not found)/i.test(text)) return 'schema';
  if (state === '42501' || state?.startsWith('28') || /permission denied|insufficient privilege|authentication failed/i.test(text)) return 'privilege';
  if (state?.startsWith('23') || /violates.*constraint|duplicate key value|not-null constraint/i.test(text)) return 'constraint';
  return 'other';
}
export function extractErrors(source, logs, known = []) {
  require(['auth', 'db'].includes(source), 'diagnostic_service_rejected');
  const entries = [];
  for (const line of String(logs).split(/\r?\n/)) {
    if (/\b(?:STATEMENT|QUERY|DETAIL)\s*:|^\s*(?:COPY\b|\\\.|VALUES\b)/i.test(line)) continue;
    let record;
    try { record = JSON.parse(line); } catch { /* PostgreSQL text log. */ }
    let texts = [];
    if (record && typeof record === 'object' && !Array.isArray(record)) {
      if (!['error', 'fatal', 'panic'].includes(String(record.level).toLowerCase()) && typeof record.error !== 'string' && !record.error?.message) continue;
      texts = [record.msg, typeof record.error === 'string' ? record.error : record.error?.message, record.message].filter(value => typeof value === 'string');
    } else if (/\b(?:ERROR|FATAL|PANIC):/i.test(line)) texts = [line];
    for (const raw of [...new Set(texts)]) {
      const match = raw.match(/\bSQLSTATE[\s:='"]+([0-9A-Z]{5})\b/i);
      const state = match?.[1].toUpperCase() || (/^[0-9A-Z]{5}$/.test(record?.code || '') ? record.code : undefined);
      const text = redact(raw, known).replace(/[\r\n]+/g, ' ').slice(0, 300);
      if (!text.trim()) continue;
      entries.push({ service: source, category: classify(text, state), ...(state ? { sqlstate: state } : {}), message: text });
    }
  }
  return entries;
}
export const ghaEscape = text => String(text).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
export function annotation(entry) { return '::notice title=Local service diagnosis::' + ghaEscape('[' + entry.service + '/' + entry.category + (entry.sqlstate ? ' SQLSTATE ' + entry.sqlstate : '') + '] ' + entry.message); }
function captureLogs(name) {
  const result = spawnSync('docker', ['logs', '--tail', '160', name], dockerOptions());
  require(!result.error && result.status === 0, 'diagnostic_log_capture_failed');
  return String(result.stdout || '') + '\n' + String(result.stderr || '');
}
async function save(report) {
  const directory = resolve(root, '.tmp/infrastructure'), filename = resolve(directory, 'ci-service-diagnostics.json');
  await mkdir(directory, { recursive: true });
  try { const stat = await lstat(filename); require(stat.isFile() && !stat.isSymbolicLink(), 'diagnostic_output_path_rejected'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  await writeFile(filename, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
}
export async function collectDiagnostics({ run = execFileSync, logs = captureLogs, write = save, workspace = root } = {}) {
  const rows = verifyTarget(run, workspace), known = secretValues(rows);
  const entries = [];
  for (const [index, service] of ['auth', 'db'].entries()) entries.push(...extractErrors(service, logs(names[index]), known));
  const unique = [...new Map(entries.map(entry => [JSON.stringify(entry), entry])).values()];
  // Keep both services represented even when database startup errors are numerous.
  const selected = ['auth', 'db'].flatMap(service => unique.filter(entry => entry.service === service).slice(-4));
  const report = { format: 'erpx_ci_service_diagnostics_v1', projectId: PROJECT, collectedAt: new Date().toISOString(), readOnly: true, rawLogsSaved: false, credentialsSaved: false, entries: selected, truncated: unique.length > selected.length };
  await write(report);
  return report;
}
export async function main(args = process.argv.slice(2), dependencies) {
  if (!args.length || (args.length === 1 && args[0] === '--plan')) { console.log(JSON.stringify({ mode: 'offline_plan', projectId: PROJECT, dockerRead: false, configRead: false, writesPerformed: false })); return; }
  require(args.length === 1 && args[0] === '--collect', 'use_plan_or_collect_only');
  const report = await collectDiagnostics(dependencies);
  for (const entry of report.entries) console.log(annotation(entry));
  console.log(JSON.stringify({ collected: true, entries: report.entries.length, rawLogsSaved: false, report: '.tmp/infrastructure/ci-service-diagnostics.json' }));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(JSON.stringify({ collected: false, failure: error instanceof DiagnosticError ? error.message : 'diagnostics_failed_details_withheld' })); process.exitCode = 1; });
