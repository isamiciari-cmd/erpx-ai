/** Local review server. No hosted configuration, demo identity or admin key is exposed. */
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateRuntime, verifyLocalMarker } from '../local-financial-acceptance.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
if (!args.length || (args.length === 1 && args[0] === '--plan')) {
  console.log(JSON.stringify({ mode: 'offline_plan', api: 'http://127.0.0.1:56321', app: 'http://127.0.0.1:5373', privateConfigRead: false, started: false }));
} else {
  assert.deepEqual(args.slice(0, 2), ['--run', '--config']);
  assert.equal(args.length, 3);
  assert.equal(resolve(args[2]), resolve(root, '.tmp/infrastructure/local-runtime.private.json'));
  const config = validateRuntime(JSON.parse(await readFile(resolve(args[2]), 'utf8')));
  verifyLocalMarker();
  for (const key of Object.keys(process.env)) if (/^(VITE_|SUPABASE_|OPENAI_|GEMINI_|ANTHROPIC_)/.test(key)) delete process.env[key];
  const [{ createServer }, { default: react }, { default: tailwindcss }] = await Promise.all([import('vite'), import('@vitejs/plugin-react'), import('@tailwindcss/vite')]);
  const normalizedRoot = root.replaceAll('\\', '/');
  const server = await createServer({
    root, configFile: false, envDir: false, logLevel: 'warn',
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': resolve(root, 'src') } },
    cacheDir: resolve(root, 'node_modules/.vite-local-review'),
    assetsInclude: ['**/*.svg', '**/*.csv'],
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(config.apiUrl),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(config.anonKey),
      'import.meta.env.VITE_DEMO_MODE': JSON.stringify('false'),
    },
    server: {
      host: '127.0.0.1', port: 5373, strictPort: true,
      fs: { strict: true, allow: [root], deny: [
        '**/.env*', '**/*.private.*', '**/*.{crt,pem,key}',
        ...['.tmp', '.git', '.vercel', 'supabase', 'database', 'scripts'].map(name => normalizedRoot + '/' + name + (name === '.git' ? '' : '/**')),
      ] },
    },
  });
  await server.listen();
  const evidence = { projectId: config.projectId, pid: process.pid, appUrl: config.appUrl, apiUrl: config.apiUrl, startedAt: new Date().toISOString(), serverOnlyValuesExposed: false };
  await mkdir(resolve(root, '.tmp/infrastructure'), { recursive: true });
  await writeFile(resolve(root, '.tmp/infrastructure/local-app-process.json'), JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({ started: true, appUrl: config.appUrl, apiUrl: config.apiUrl }));
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await server.close(); process.exit(0); });
}
