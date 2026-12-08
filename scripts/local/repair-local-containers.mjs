import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { withLocalDockerSocket } from './docker-socket-config.mjs';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const recovery = process.argv.includes('--recovery');
const root = recovery ? resolve(repository, '.tmp/recovery-target') : repository;
const project = recovery ? 'erpx-ai-sprint2b-dr-20261205' : 'erpx-ai-sprint2b-20261205';
const args = process.argv.slice(2).filter(value => value !== '--recovery');
const configuredTtl = Number(readFileSync(resolve(root, 'supabase/config.toml'), 'utf8').match(/^jwt_expiry\s*=\s*(\d+)\s*$/m)?.[1]);
assert.ok([90, 900].includes(configuredTtl), 'Only the reviewed local token lifetimes are supported.');
const windows = process.platform === 'win32';
const dockerContext = windows ? 'desktop-linux' : 'default';
const env = { ...process.env, DOCKER_CONTEXT: dockerContext };
delete env.DOCKER_HOST;
const context = JSON.parse(execFileSync('docker', ['context', 'inspect', dockerContext], { env, encoding: 'utf8' }))[0];
assert.equal(context.Endpoints.docker.Host, windows ? 'npipe:////./pipe/dockerDesktopLinuxEngine' : 'unix:///var/run/docker.sock', 'Only the verified local Docker engine is permitted.');
const socketPath = windows ? '\\\\.\\pipe\\dockerDesktopLinuxEngine' : '/var/run/docker.sock';
const apiVersion = execFileSync('docker', ['version', '--format', '{{.Server.APIVersion}}'], { env, encoding: 'utf8' }).trim();
assert.match(apiVersion, /^1\.\d+$/);
const api = (method, path, body) => new Promise((accept, reject) => {
  const data = body === undefined ? undefined : JSON.stringify(body);
  const request = http.request({ socketPath, method, path: '/v' + apiVersion + path,
    headers: { ...(data === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }) } }, response => {
    const chunks = [];
    response.on('data', chunk => chunks.push(chunk));
    response.on('end', () => {
      if (response.statusCode >= 400) { const error = new Error('Local Docker request failed with HTTP ' + response.statusCode); const raw = Buffer.concat(chunks).toString('utf8'); error.detail = raw.slice(0,1000); try { error.detail = JSON.parse(raw).message || error.detail; } catch {} return reject(error); }
      const text = Buffer.concat(chunks).toString('utf8');
      try { accept(text ? JSON.parse(text) : null); } catch { reject(new Error('Unrecognized Docker response.')); }
    });
  });
  request.setTimeout(30000, () => request.destroy(new Error('Local Docker request timed out.')));
  request.on('error', reject);
  request.end(data);
});
const archive = (method, path, buffer) => new Promise((accept, reject) => {
  const request = http.request({ socketPath, method, path: '/v' + apiVersion + path, headers: buffer ? { 'Content-Type': 'application/x-tar', 'Content-Length': buffer.length } : {} }, response => {
    const chunks = []; response.on('data', chunk => chunks.push(chunk));
    response.on('end', () => response.statusCode < 400 ? accept(Buffer.concat(chunks)) : reject(new Error('Local runtime file transfer failed with HTTP ' + response.statusCode)));
  });
  request.setTimeout(30000, () => request.destroy(new Error('Local runtime file transfer timed out.')));
  request.on('error', reject); request.end(buffer);
});

function owned(container) {
  assert.equal(container.Config.Labels['com.supabase.cli.project'], project);
  assert.equal(resolve(container.Config.Labels['com.supabase.cli.workdir']).toLowerCase(), root.toLowerCase());
  assert.ok(container.Name.endsWith('_' + project));
}
async function ready(id) {
  for (let attempt = 0; attempt < 90; attempt++) {
    const row = await api('GET', '/containers/' + id + '/json');
    if (row.State.Status === 'running' && (row.State.Health?.Status === 'healthy' || (!row.State.Health && attempt > 4))) return true;
    if (['dead','exited'].includes(row.State.Status) || row.State.Health?.Status === 'unhealthy') return false;
    await delay(500);
  }
  return false;
}
async function waitPortsFree(bindings) {
  const ports = [...new Set(Object.values(bindings).flatMap(entries => (entries || []).map(entry => Number(entry.HostPort))))];
  for (let attempt = 0; attempt < 30; attempt++) {
    const free = await Promise.all(ports.map(port => new Promise(resolve => { const server = net.createServer(); server.once('error', () => resolve(false)); server.listen({ host: '127.0.0.1', port, exclusive: true }, () => server.close(() => resolve(true))); })));
    if (free.every(Boolean)) return;
    await delay(500);
  }
  throw new Error('The stopped local container port has not been released by Docker Desktop.');
}

async function repair(name, apply) {
  const previous = await api('GET', '/containers/' + encodeURIComponent(name) + '/json');
  owned(previous);
  const vector = name.startsWith('supabase_vector_');
  const bindings = previous.HostConfig.PortBindings || {};
  const needsBinding = Object.values(bindings).some(entries => entries?.some(entry => entry.HostIp !== '127.0.0.1'));
  const needsSocket = vector && !previous.Config.Env.some(entry => entry === 'DOCKER_HOST=unix:///var/run/docker.sock');
  const auth = name.startsWith('supabase_auth_');
  const needsTtl = auth && !previous.Config.Env.includes('GOTRUE_JWT_EXP=' + configuredTtl);
  if (!needsBinding && !needsSocket && !needsTtl) return { name, changed: false, ready: previous.State.Status === 'running' };
  if (!apply) return { name, loopbackBindingRequired: needsBinding, localSocketRequired: needsSocket, ...(auth ? { tokenTtlSeconds: configuredTtl } : {}), applied: false };

  const configuration = Object.fromEntries(['Image','Hostname','User','Env','Cmd','Entrypoint','WorkingDir','Labels','Volumes','ExposedPorts','Healthcheck','StopSignal'].filter(key => previous.Config[key] != null).map(key => [key, previous.Config[key]]));
  let host = structuredClone(previous.HostConfig);
  if (needsTtl) configuration.Env = configuration.Env.filter(entry => !entry.startsWith('GOTRUE_JWT_EXP=')).concat('GOTRUE_JWT_EXP=' + configuredTtl);
  for (const entries of Object.values(host.PortBindings || {})) for (const entry of entries || []) entry.HostIp = '127.0.0.1';
  if (needsSocket) {
    configuration.Env = previous.Config.Env.filter(entry => !entry.startsWith('DOCKER_HOST=')).concat('DOCKER_HOST=unix:///var/run/docker.sock');
    host = withLocalDockerSocket(host);
  }
  const networks = Object.entries(previous.NetworkSettings.Networks);
  const endpointConfig = Object.fromEntries(networks.map(([network, settings]) => [network, { Aliases: (settings.Aliases || []).filter(alias => alias !== previous.Id.slice(0,12)), ...(settings.DriverOpts ? { DriverOpts: settings.DriverOpts } : {}) }]));
  const backupName = name + '-before-local-repair';
  const runtimeFiles = [];
  if (name.startsWith('supabase_kong_')) {
    for (const entry of previous.Config.Env.filter(value => /^(?:KONG_SSL_CERT(?:_KEY)?|KONG_DECLARATIVE_CONFIG)=/.test(value))) {
      const path = entry.slice(entry.indexOf('=') + 1);
      assert.ok(path.startsWith('/home/kong/') && !path.includes('..'));
      runtimeFiles.push({ directory: '/home/kong', bytes: await archive('GET', '/containers/' + previous.Id + '/archive?path=' + encodeURIComponent(path)) });
    }
  }
  let replacement;
  let stage = 'create';
  await api('POST', '/containers/' + previous.Id + '/stop?t=10');
  for (const [network] of networks) await api('POST', '/networks/' + encodeURIComponent(network) + '/disconnect', { Container: previous.Id, Force: true });
  await api('POST', '/containers/' + previous.Id + '/rename?name=' + encodeURIComponent(backupName));
  try {
    await waitPortsFree(bindings);
    replacement = await api('POST', '/containers/create?name=' + encodeURIComponent(name), { ...configuration, HostConfig: host, NetworkingConfig: { EndpointsConfig: endpointConfig } });
    for (const file of runtimeFiles) await archive('PUT', '/containers/' + replacement.Id + '/archive?path=' + encodeURIComponent(file.directory), file.bytes);
    stage = 'start';
    try { execFileSync('docker', ['start', replacement.Id], { env, stdio: 'pipe' }); } catch (failure) { const error = new Error('Local Docker start failed.'); error.detail = failure.stderr?.toString('utf8'); throw error; }
    stage = 'health';
    if (!await ready(replacement.Id)) { const error = new Error('Replacement did not become ready.'); const logs = spawnSync('docker', ['logs','--tail','20',replacement.Id], { env, encoding:'utf8', stdio:'pipe' }); error.detail = String(logs.stdout || '') + String(logs.stderr || ''); throw error; }
    await api('DELETE', '/containers/' + previous.Id + '?v=false');
    return { name, changed: true, loopback: true, ...(auth ? { tokenTtlSeconds: configuredTtl } : {}), ...(vector ? { dockerSocket: 'local-unix-readonly-mount', tcpDaemonExposed: false } : {}), ready: true };
  } catch (error) {
    let detail = String(error.detail || error.message);
    for (const entry of previous.Config.Env || []) { const equals = entry.indexOf('='); if (/KEY|SECRET|PASSWORD|TOKEN/i.test(entry.slice(0,equals)) && entry.length - equals > 4) detail = detail.replaceAll(entry.slice(equals + 1), '[redacted]'); }
    detail = detail.replace(/eyJ[A-Za-z0-9_.-]+|sb_(?:secret|publishable)_[A-Za-z0-9_-]+/g, '[redacted]');
    if (replacement) {
      await api('POST', '/containers/' + replacement.Id + '/stop?t=5').catch(() => {});
      await api('DELETE', '/containers/' + replacement.Id + '?v=false').catch(() => {});
    }
    await api('POST', '/containers/' + previous.Id + '/rename?name=' + encodeURIComponent(name));
    for (const [network, settings] of networks) await api('POST', '/networks/' + encodeURIComponent(network) + '/connect', { Container: previous.Id, EndpointConfig: { Aliases: settings.Aliases || [] } });
    await api('POST', '/containers/' + previous.Id + '/start');
    throw new Error('Local container repair failed at ' + stage + ' for ' + name + '; original configuration was restored. ' + detail);
  }
}

try {
  assert.ok(args.length === 0 || (args.length === 1 && args[0] === '--apply'));
  const names = ['db','kong','studio','inbucket','analytics','vector','auth'].map(service => 'supabase_' + service + '_' + project);
  for (const name of names) console.log(JSON.stringify(await repair(name, args[0] === '--apply')));
} catch (error) {
  console.error(JSON.stringify({ passed: false, message: error.message }));
  process.exitCode = 1;
}
