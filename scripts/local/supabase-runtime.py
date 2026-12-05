"""Pinned local Supabase lifecycle. Never links, pushes or deploys a hosted project."""
import argparse
import csv
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tomllib

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')

ROOT = Path(__file__).resolve().parents[2]
PROJECT = 'erpx-ai-sprint2b-20261205'
NETWORK = 'erpx-sprint2b-20261205'
DEST = ROOT / '.tmp/infrastructure'


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def cli():
    candidates = [os.environ.get('SUPABASE_CLI_PATH'), shutil.which('supabase'), shutil.which('supabase.exe')]
    cache = Path(os.environ.get('LOCALAPPDATA', '')) / 'npm-cache/_npx'
    if cache.is_dir():
        candidates.extend(str(p) for p in cache.glob('*/node_modules/@supabase/cli-windows-x64/bin/supabase.exe'))
    return next((str(Path(p).resolve()) for p in candidates if p and Path(p).is_file()), None)


def environment():
    env = dict(os.environ)
    for name in list(env):
        if name.startswith(('SUPABASE_', 'OPENAI_', 'GEMINI_', 'ANTHROPIC_', 'AWS_', 'S3_')) or name in ['DATABASE_URL', 'PGPASSWORD', 'DOCKER_HOST']:
            env.pop(name, None)
    env['DOCKER_CONTEXT'] = 'desktop-linux' if os.name == 'nt' else 'default'
    env['DO_NOT_TRACK'] = '1'
    return env


def preflight():
    config = tomllib.loads((ROOT / 'supabase/config.toml').read_text(encoding='utf-8-sig'))
    require(config['project_id'] == PROJECT, 'The isolated project ID does not match.')
    require(config['api']['port'] == 56321 and config['db']['port'] == 56322, 'Only the pinned local ports are permitted.')
    require(config['db']['migrations']['enabled'], 'Migration replay must remain enabled.')
    require(not (ROOT / 'supabase/.temp/project-ref').exists(), 'A linked project reference is not permitted in this isolated worktree.')
    context = subprocess.check_output(['docker', 'context', 'show'], text=True, env=environment()).strip()
    require(context == ('desktop-linux' if os.name == 'nt' else 'default'), 'The verified local Docker context is required.')
    details = json.loads(subprocess.check_output(['docker', 'context', 'inspect', context], text=True, env=environment()))[0]
    require(details['Endpoints']['docker']['Host'] == ('npipe:////./pipe/dockerDesktopLinuxEngine' if os.name == 'nt' else 'unix:///var/run/docker.sock'), 'Only the local Docker engine is permitted.')
    binary = cli()
    require(binary, 'The installed Supabase CLI was not found.')
    return binary


def sanitize(value):
    value = re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]', '', value)
    value = re.sub(r'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+', '[JWT redacted]', value)
    value = re.sub(r'sb_(?:secret|publishable)_[A-Za-z0-9_-]+', '[local key redacted]', value)
    value = re.sub(r'(postgres(?:ql)?://)[^@\s]+@', r'\1[credentials redacted]@', value)
    # CLI v3 prints S3 credentials in Unicode tables, without '=' or ':'.
    value = re.sub(r'\b[0-9A-Fa-f]{32,64}\b', '[local material redacted]', value)
    value = re.sub(r'(?i)((?:password|jwt_secret|service_role_key|anon_key|secret_key|access_key|api_key)\s*[=:]\s*)[^\s,]+', r'\1[redacted]', value)
    return value


def secure_write(file, text):
    file.parent.mkdir(parents=True, exist_ok=True)
    require(not file.is_symlink(), 'A private output may not be a symbolic link.')
    temporary = file.with_name(file.name + '.tmp')
    require(not temporary.exists(), 'A private output temporary file already exists.')
    temporary.touch()
    if os.name == 'nt':
        identity = subprocess.check_output(['whoami', '/user', '/fo', 'csv', '/nh'], text=True)
        sid = next(csv.reader([identity.strip()]))[-1]
        require(re.fullmatch(r'S-1-[0-9-]+', sid), 'Unable to resolve private file owner.')
        result = subprocess.run(['icacls', str(temporary), '/inheritance:r', '/grant:r', '*' + sid + ':(F)', '*S-1-5-18:(F)'], capture_output=True)
        require(result.returncode == 0, 'Unable to restrict private output ACL.')
    else:
        temporary.chmod(0o600)
    temporary.write_text(text, encoding='utf-8')
    temporary.replace(file)


def database_proof(require_marker=False):
    container = 'supabase_db_' + PROJECT
    state = json.loads(subprocess.check_output(['docker', 'inspect', container], env=environment(), text=True))[0]
    require(state['Config']['Labels'].get('com.supabase.cli.project') == PROJECT and state['State']['Running'], 'The owned local database container is not running.')
    bindings = state['HostConfig']['PortBindings'].get('5432/tcp', [])
    require(bindings and all(row['HostIp'] == '127.0.0.1' and row['HostPort'] == '56322' for row in bindings), 'The database must be bound only to the pinned loopback port.')
    if require_marker:
        result = subprocess.run(['docker','exec',container,'psql','-U','postgres','-d','postgres','-X','-qAt','-v','ON_ERROR_STOP=1','-c',"SELECT project_id||'|'||synthetic_only::text FROM private.erpx_local_environment WHERE singleton"], env=environment(), capture_output=True, text=True)
        require(result.returncode == 0 and result.stdout.strip() == PROJECT + '|true', 'The disposable local database marker is required.')
    return container


def mark_database():
    container = database_proof()
    sql = """BEGIN;
CREATE SCHEMA IF NOT EXISTS private AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA private FROM PUBLIC,anon,authenticated;
CREATE TABLE IF NOT EXISTS private.erpx_local_environment(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),project_id text NOT NULL,synthetic_only boolean NOT NULL CHECK(synthetic_only),created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE private.erpx_local_environment ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.erpx_local_environment FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO private.erpx_local_environment(singleton,project_id,synthetic_only) VALUES(true,'erpx-ai-sprint2b-20261205',true) ON CONFLICT(singleton) DO NOTHING;
COMMIT;"""
    result = subprocess.run(['docker','exec','-i',container,'psql','-U','postgres','-d','postgres','-X','-qAt','-v','ON_ERROR_STOP=1'], input=sql, env=environment(), capture_output=True, text=True)
    require(result.returncode == 0, 'Local marker initialization failed; details withheld.')
    database_proof(require_marker=True)
    print(json.dumps({'local_marker_verified': True, 'project_id': PROJECT}))


def start(binary, operation='start'):
    DEST.mkdir(parents=True, exist_ok=True)
    if operation in ('reset', 'migrate'):
        database_proof(require_marker=True)
        command = [binary, *(['db', 'reset'] if operation == 'reset' else ['migration', 'up']), '--workdir', str(ROOT), '--yes']
    else:
        networks = subprocess.check_output(['docker','network','ls','--format','{{.Name}}'], env=environment(), text=True).splitlines()
        if NETWORK not in networks:
            created = subprocess.run(['docker','network','create','--driver','bridge','--opt','com.docker.network.bridge.host_binding_ipv4=127.0.0.1','--label','erpx.disposable.project='+PROJECT,NETWORK], env=environment(), capture_output=True)
            require(created.returncode == 0, 'Unable to initialize the isolated local Docker network.')
        command = [binary, 'start', '--workdir', str(ROOT), '--network-id', NETWORK, '--yes', '--output-format', 'text']
    process = subprocess.Popen(command, cwd=ROOT, env=environment(), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace', bufsize=1)
    with (DEST / 'startup.sanitized.log').open('a', encoding='utf-8') as log:
        for line in process.stdout:
            safe = sanitize(line)
            log.write(safe)
            log.flush()
            print(safe, end='', flush=True)
    code = process.wait()
    print(json.dumps({'operation': operation, 'local_only': True, 'exit_code': code, 'project_id': PROJECT}), flush=True)
    return code


def capture_status(binary):
    result = subprocess.run([binary, 'status', '--workdir', str(ROOT), '-o', 'json'], cwd=ROOT, env=environment(), capture_output=True, text=True, encoding='utf-8', errors='replace')
    require(result.returncode == 0, 'Local status is not ready; inspect sanitized startup/container logs.')
    try:
        data = json.loads(result.stdout)
    except ValueError:
        beginning, end = result.stdout.find('{'), result.stdout.rfind('}')
        require(beginning >= 0 and end >= beginning, 'Unrecognized local status response.')
        data = json.loads(result.stdout[beginning:end + 1])
    api = data.get('API_URL') or data.get('api_url')
    database = data.get('DB_URL') or data.get('db_url')
    require(api in ['http://127.0.0.1:56321', 'http://localhost:56321'], 'The local API endpoint is not pinned.')
    require(isinstance(database, str) and re.match(r'^postgres(?:ql)?://[^@]+@(?:127\.0\.0\.1|localhost):56322/postgres$', database), 'The local database endpoint is not pinned.')
    anon = data.get('ANON_KEY') or data.get('PUBLISHABLE_KEY')
    service = data.get('SERVICE_ROLE_KEY') or data.get('SECRET_KEY')
    require(isinstance(anon, str) and isinstance(service, str), 'Local API keys were not returned by the local CLI.')
    runtime = {'projectId': PROJECT, 'apiUrl': api, 'anonKey': anon, 'serviceRoleKey': service, 'databaseUrl': database,
               'appUrl': 'http://127.0.0.1:5373', 'studioUrl': 'http://127.0.0.1:56323',
               'dbContainer': 'supabase_db_' + PROJECT, 'network': NETWORK, 'capturedAt': datetime.now(timezone.utc).isoformat()}
    secure_write(DEST / 'local-runtime.private.json', json.dumps(runtime, indent=2) + '\n')
    secure_write(ROOT / '.env.local', 'VITE_SUPABASE_URL=' + api + '\nVITE_SUPABASE_ANON_KEY=' + anon + '\nVITE_DEMO_MODE=false\n')
    secure_write(ROOT / '.env.server.local', 'SUPABASE_URL=' + api + '\nSUPABASE_ANON_KEY=' + anon + '\nSUPABASE_SERVICE_ROLE_KEY=' + service + '\nDATABASE_URL=' + database + '\nAI_PROVIDER=disabled\nAI_ALLOW_PAID_PROVIDER=false\n')
    print(json.dumps({'local_only': True, 'configured': True, 'project_id': PROJECT, 'api_url': api, 'studio_url': runtime['studioUrl'], 'app_url': runtime['appUrl'], 'credentials_printed': False, 'private_runtime': '.tmp/infrastructure/local-runtime.private.json'}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation', choices=['start', 'status', 'plan', 'reset', 'migrate', 'mark'])
    args = parser.parse_args()
    if args.operation == 'plan':
        print(json.dumps({'project_id': PROJECT, 'local_only': True, 'api_port': 56321, 'db_port': 56322, 'studio_port': 56323, 'app_port': 5373, 'applied': False}))
        return
    binary = preflight()
    if args.operation in ('start', 'reset', 'migrate'):
        sys.exit(start(binary, args.operation))
    if args.operation == 'mark':
        mark_database()
        return
    capture_status(binary)


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(sanitize(str(error)), file=sys.stderr)
        sys.exit(1)
