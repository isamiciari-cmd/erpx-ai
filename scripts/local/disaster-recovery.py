"""Full local-only database and Storage recovery rehearsal. Default: offline plan.

The two targets and ports are fixed. No connection argument or hosted operation
exists. Archives include synthetic Auth hashes and are private, ignored files.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
import tomllib

ROOT = Path(__file__).resolve().parents[2]
SOURCE = 'erpx-ai-sprint2b-20261205'
TARGET = 'erpx-ai-sprint2b-dr-20261205'
WORK = ROOT / '.tmp/recovery-target'
DEST = ROOT / '.tmp/infrastructure/recovery'
NETWORK = 'erpx-sprint2b-dr-20261205'
spec = importlib.util.spec_from_file_location('local_runtime', Path(__file__).with_name('supabase-runtime.py'))
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)
require = runtime.require
env = runtime.environment


def run(args, **options):
    result = subprocess.run(args, env=env(), capture_output=True, **options)
    require(result.returncode == 0, 'Local recovery operation failed (' + args[0] + '); raw output withheld.')
    return result.stdout


def container(service, project):
    require(project in (SOURCE, TARGET), 'Unknown recovery project.')
    return 'supabase_' + service + '_' + project


def proof(project, marker=True):
    expected_work = ROOT if project == SOURCE else WORK
    port = '56322' if project == SOURCE else '57322'
    name = container('db', project)
    row = json.loads(run(['docker', 'inspect', name], text=True))[0]
    require(row['Config']['Labels'].get('com.supabase.cli.project') == project, 'Recovery project ownership mismatch.')
    require(Path(row['Config']['Labels'].get('com.supabase.cli.workdir', '')).resolve() == expected_work, 'Recovery worktree ownership mismatch.')
    require(row['State']['Running'], 'Owned recovery database is not running.')
    bindings = row['HostConfig']['PortBindings'].get('5432/tcp', [])
    require(bindings and all(value['HostIp'] == '127.0.0.1' and value['HostPort'] == port for value in bindings), 'Recovery database is not confined to its pinned loopback port.')
    if marker:
        value = sql(project, "SELECT project_id||'|'||synthetic_only::text FROM private.erpx_local_environment WHERE singleton")
        require(value.strip() == project + '|true', 'Disposable recovery marker missing.')
    return row


def sql(project, query, database='postgres'):
    return run(['docker', 'exec', '-i', container('db', project), 'psql', '-U', 'supabase_admin', '-d', database, '-X', '-qAt', '-v', 'ON_ERROR_STOP=1'], input=query, text=True)


def mark(project, restored=False):
    proof(project, marker=False)
    if restored:
        require(sql(project, "SELECT project_id||'|'||synthetic_only::text FROM private.erpx_local_environment WHERE singleton").strip() == SOURCE + '|true', 'Restored source marker provenance mismatch.')
        sql(project, "UPDATE private.erpx_local_environment SET project_id='" + TARGET + "' WHERE singleton AND synthetic_only")
    else:
        sql(project, """CREATE SCHEMA IF NOT EXISTS private AUTHORIZATION postgres;
CREATE TABLE IF NOT EXISTS private.erpx_local_environment(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),project_id text NOT NULL,synthetic_only boolean NOT NULL CHECK(synthetic_only),created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE private.erpx_local_environment ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON SCHEMA private FROM PUBLIC,anon,authenticated;
REVOKE ALL ON private.erpx_local_environment FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO private.erpx_local_environment VALUES(true,'""" + project + "',true,now()) ON CONFLICT(singleton) DO NOTHING;")
    proof(project)


def prepare():
    runtime.preflight()
    require(WORK.resolve().is_relative_to(ROOT / '.tmp'), 'Recovery path escaped the disposable workspace.')
    marker = WORK / 'local-recovery-target.json'
    if WORK.exists():
        require(marker.is_file() and json.loads(marker.read_text())['projectId'] == TARGET, 'Refusing an unowned recovery directory.')
    WORK.mkdir(parents=True, exist_ok=True)
    (WORK / 'supabase').mkdir(exist_ok=True)
    for name in ['migrations', 'functions']:
        shutil.copytree(ROOT / 'supabase' / name, WORK / 'supabase' / name, dirs_exist_ok=True)
    shutil.copy2(ROOT / 'supabase/seed.sql', WORK / 'supabase/seed.sql')
    text = (ROOT / 'supabase/config.toml').read_text(encoding='utf-8-sig').replace(SOURCE, TARGET)
    for before, after in [(56320,57320),(56321,57321),(56322,57322),(56323,57323),(56324,57324),(56327,57327),(56329,57329),(5373,5473),(8283,8383)]:
        text = re.sub(r'(?<!\d)' + str(before) + r'(?!\d)', str(after), text)
    require('env(OPENAI' not in text and 'openai_api_key = ""' in text, 'Recovery provider isolation must remain explicit.')
    (WORK / 'supabase/config.toml').write_text(text, encoding='utf-8')
    marker.write_text(json.dumps({'projectId': TARGET, 'sourceProject': SOURCE, 'syntheticOnly': True}), encoding='utf-8')
    print(json.dumps({'prepared': True, 'projectId': TARGET, 'migrationFiles': len(list((WORK / 'supabase/migrations').glob('*.sql')))}))


def configuration():
    require((WORK / 'local-recovery-target.json').is_file(), 'Prepare the owned recovery target first.')
    config = tomllib.loads((WORK / 'supabase/config.toml').read_text())
    require(config['project_id'] == TARGET and config['api']['port'] == 57321 and config['db']['port'] == 57322, 'Recovery target configuration mismatch.')
    require(not (WORK / 'supabase/.temp/project-ref').exists(), 'A hosted project link is forbidden.')
    return runtime.cli()


def start():
    binary = configuration()
    networks = run(['docker', 'network', 'ls', '--format', '{{.Name}}'], text=True).splitlines()
    if NETWORK not in networks:
        run(['docker', 'network', 'create', '--driver', 'bridge', '--opt', 'com.docker.network.bridge.host_binding_ipv4=127.0.0.1', '--label', 'erpx.disposable.project=' + TARGET, NETWORK])
    DEST.mkdir(parents=True, exist_ok=True)
    process = subprocess.Popen([binary, 'start', '--workdir', str(WORK), '--network-id', NETWORK, '--yes', '--output-format', 'text'], cwd=WORK, env=env(), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace')
    with (DEST / 'startup.sanitized.log').open('a', encoding='utf-8') as log:
        for line in process.stdout:
            safe = runtime.sanitize(line)
            log.write(safe)
            log.flush()
            print(safe, end='', flush=True)
    require(process.wait() == 0, 'Recovery stack startup did not complete.')
    print(json.dumps({'started': True, 'projectId': TARGET, 'next': 'repair-local-containers.mjs --recovery --apply, then disaster-recovery.py status'}))


def status():
    binary = configuration()
    data = json.loads(run([binary, 'status', '--workdir', str(WORK), '-o', 'json'], text=True))
    require(data['API_URL'] == 'http://127.0.0.1:57321' and '@127.0.0.1:57322/postgres' in data['DB_URL'], 'Recovery runtime target mismatch.')
    mark(TARGET)
    value = {'projectId': TARGET, 'apiUrl': data['API_URL'], 'databaseUrl': data['DB_URL'], 'anonKey': data['ANON_KEY'], 'serviceRoleKey': data['SERVICE_ROLE_KEY'], 'appUrl': 'http://127.0.0.1:5473', 'dbContainer': container('db', TARGET)}
    runtime.secure_write(DEST / 'local-runtime.private.json', json.dumps(value, indent=2))
    print(json.dumps({'ready': True, 'projectId': TARGET, 'apiUrl': value['apiUrl'], 'credentialsPrinted': False}))


def secure_binary(path, command, source=None):
    require(not path.exists(), 'Refusing to replace an existing private recovery archive.')
    runtime.secure_write(path, '')
    with path.open('wb') as output:
        result = subprocess.run(command, env=env(), stdin=source, stdout=output, stderr=subprocess.PIPE)
    require(result.returncode == 0, 'Recovery archive operation failed; raw output withheld.')
    with path.open('rb') as content:
        digest = hashlib.file_digest(content, 'sha256').hexdigest()
    return {'file': path.name, 'bytes': path.stat().st_size, 'sha256': digest}


def fingerprint(project):
    query = r"""SELECT format('SELECT json_build_object(''table'',%L,''rows'',count(*),''contentHash'',md5(coalesce(string_agg(h,'''' ORDER BY h),''''))) FROM (SELECT md5(to_jsonb(t)::text) h FROM %I.%I t) r;',n.nspname||'.'||c.relname,n.nspname,c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('public','auth','storage','erpx_private','private','supabase_migrations') AND c.relkind IN ('r','p') AND c.relname<>'erpx_local_environment' ORDER BY n.nspname,c.relname
\gexec
"""
    rows = [json.loads(line) for line in sql(project, query).splitlines() if line.strip()]
    audit = (ROOT / 'database/inspection/schema-audit.sql').read_text(encoding='utf-8-sig').replace('false AS include_storage_policies', 'true AS include_storage_policies')
    catalog = json.loads(sql(project, audit))
    catalog.pop('captured_at', None)
    security = json.loads(sql(project, """WITH schemas AS(SELECT oid,nspname,nspowner,nspacl FROM pg_namespace WHERE nspname IN('public','auth','storage','erpx_private','private','supabase_migrations')),
relations AS(SELECT c.*,n.nspname FROM pg_class c JOIN schemas n ON n.oid=c.relnamespace WHERE c.relkind IN('r','p','v','m','S'))
SELECT jsonb_build_object(
'schemas',(SELECT jsonb_agg(jsonb_build_array(nspname,pg_get_userbyid(nspowner),nspacl::text) ORDER BY nspname) FROM schemas),
'relations',(SELECT jsonb_agg(jsonb_build_array(nspname,relname,relkind,pg_get_userbyid(relowner),relrowsecurity,relforcerowsecurity,relacl::text) ORDER BY nspname,relname) FROM relations),
'policies',(SELECT jsonb_agg(jsonb_build_array(r.nspname,r.relname,p.polname,p.polcmd,p.polpermissive,(SELECT array_agg(pg_get_userbyid(role) ORDER BY pg_get_userbyid(role)) FROM unnest(p.polroles) role),pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid)) ORDER BY r.nspname,r.relname,p.polname) FROM pg_policy p JOIN relations r ON r.oid=p.polrelid),
'constraints',(SELECT jsonb_agg(jsonb_build_array(r.nspname,r.relname,c.conname,pg_get_constraintdef(c.oid,true),c.convalidated) ORDER BY r.nspname,r.relname,c.conname) FROM pg_constraint c JOIN relations r ON r.oid=c.conrelid),
'triggers',(SELECT jsonb_agg(jsonb_build_array(r.nspname,r.relname,t.tgname,t.tgenabled,md5(pg_get_triggerdef(t.oid,true))) ORDER BY r.nspname,r.relname,t.tgname) FROM pg_trigger t JOIN relations r ON r.oid=t.tgrelid WHERE NOT t.tgisinternal),
'routines',(SELECT jsonb_agg(jsonb_build_array(n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),pg_get_userbyid(p.proowner),p.proacl::text,md5(pg_get_functiondef(p.oid))) ORDER BY n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)) FROM pg_proc p JOIN schemas n ON n.oid=p.pronamespace WHERE p.prokind IN('f','p')),
'defaultGrants',(SELECT jsonb_agg(jsonb_build_array(pg_get_userbyid(d.defaclrole),coalesce(n.nspname,''),d.defaclobjtype,d.defaclacl::text) ORDER BY pg_get_userbyid(d.defaclrole),coalesce(n.nspname,''),d.defaclobjtype) FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace WHERE d.defaclnamespace=0 OR d.defaclnamespace IN(SELECT oid FROM schemas))
);"""))
    sequence_query = r"""SELECT format('SELECT json_build_array(%L,last_value,is_called) FROM %I.%I;',n.nspname||'.'||c.relname,n.nspname,c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind='S' AND n.nspname IN('public','auth','storage','erpx_private','private','supabase_migrations') ORDER BY n.nspname,c.relname
\gexec
"""
    sequences = [json.loads(line) for line in sql(project, sequence_query).splitlines() if line.strip()]
    return {'tables': rows, 'sequences': sequences, 'catalogHash': hashlib.sha256(json.dumps(catalog, sort_keys=True).encode()).hexdigest(), 'securityHash': hashlib.sha256(json.dumps(security, sort_keys=True).encode()).hexdigest(), 'catalog': catalog, 'security': security}


def services(project, stop):
    names = run(['docker', 'ps', '--filter', 'label=com.supabase.cli.project=' + project, '--format', '{{.Names}}'], text=True).splitlines()
    selected = [name for name in names if not name.startswith('supabase_db_')]
    expected_work = ROOT if project == SOURCE else WORK
    for name in selected:
        state = json.loads(run(['docker', 'inspect', name], text=True))[0]
        require(state['Config']['Labels'].get('com.supabase.cli.project') == project and Path(state['Config']['Labels'].get('com.supabase.cli.workdir', '')).resolve() == expected_work, 'Recovery service ownership mismatch.')
    if stop and selected:
        run(['docker', 'stop', '--time', '10', *selected])
    return selected


def storage_command(project, extract=False):
    name = container('storage', project)
    state = json.loads(run(['docker', 'inspect', name], text=True))[0]
    expected_work = ROOT if project == SOURCE else WORK
    require(state['Config']['Labels'].get('com.supabase.cli.project') == project and Path(state['Config']['Labels'].get('com.supabase.cli.workdir', '')).resolve() == expected_work, 'Storage container ownership mismatch.')
    mounts = [row for row in state['Mounts'] if row['Destination'] == '/mnt']
    require(len(mounts) == 1 and mounts[0]['Type'] == 'volume' and mounts[0]['Name'] == name, 'Recovery Storage volume ownership mismatch.')
    image = proof(project, marker=False)['Config']['Image']
    return ['docker', 'run', '--rm', '-i', '--network', 'none', '--label', 'erpx.disposable.project=' + TARGET, '--volumes-from', name + ('' if extract else ':ro'), '--entrypoint', 'tar', image, '-xzf' if extract else '-czf', '-', '-C', '/mnt', *([] if extract else ['.'])]


def backup():
    proof(SOURCE)
    for name in ['local-auth-storage-edge-report.json', 'local-financial-acceptance-report.json']:
        path = ROOT / '.tmp/infrastructure' / name
        require(path.is_file() and json.loads(path.read_text())['passed'], 'Complete actual local acceptance before recovery backup: ' + name)
    DEST.mkdir(parents=True, exist_ok=True)
    require(not (DEST / 'backup-manifest.json').exists(), 'A recovery backup already exists; retain it and use the existing snapshot.')
    paused = services(SOURCE, stop=True)
    try:
        snapshot = fingerprint(SOURCE)
        runtime.secure_write(DEST / 'source-fingerprint.private.json', json.dumps(snapshot, indent=2))
        database = secure_binary(DEST / 'database.private.dump', ['docker', 'exec', container('db', SOURCE), 'pg_dump', '-U', 'supabase_admin', '-d', 'postgres', '--format=custom', '--create'])
        storage = secure_binary(DEST / 'storage.private.tar.gz', storage_command(SOURCE))
        require(fingerprint(SOURCE) == snapshot, 'Source changed during the recovery snapshot.')
        manifest = {'format': 'erpx_local_recovery_backup_v1', 'sourceProject': SOURCE, 'targetProject': TARGET, 'capturedAt': datetime.now(timezone.utc).isoformat(), 'syntheticOnly': True, 'database': database, 'storage': storage, 'tablesFingerprinted': len(snapshot['tables']), 'includesAuthHashes': True, 'includesStorageBytes': True, 'includesDatabaseGrantsPoliciesAndHistory': True, 'globalRolePasswordsCopied': False}
        (DEST / 'backup-manifest.json').write_text(json.dumps(manifest, indent=2))
        print(json.dumps(manifest))
    finally:
        if paused:
            run(['docker', 'start', *paused])


def restore():
    proof(SOURCE)
    proof(TARGET)
    manifest = json.loads((DEST / 'backup-manifest.json').read_text())
    require(manifest['sourceProject'] == SOURCE and manifest['targetProject'] == TARGET and manifest['syntheticOnly'], 'Recovery archive provenance mismatch.')
    require(sql(TARGET, 'SELECT count(*) FROM auth.users').strip() == '0' and sql(TARGET, 'SELECT count(*) FROM public.companies').strip() == '0', 'The recovery target must be empty and disposable.')
    for entry in [manifest['database'], manifest['storage']]:
        path = DEST / entry['file']
        require(path.parent == DEST and path.name in ['database.private.dump', 'storage.private.tar.gz'] and path.is_file() and not path.is_symlink(), 'Unsafe recovery archive path.')
        with path.open('rb') as content:
            require(hashlib.file_digest(content, 'sha256').hexdigest() == entry['sha256'], 'Recovery archive integrity mismatch.')
    started = time.monotonic()
    paused = services(TARGET, stop=True)
    success = False
    try:
        # Only the pinned, empty recovery database is replaced. Source stays live.
        sql(TARGET, "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='postgres' AND pid<>pg_backend_pid();", database='template1')
        with (DEST / 'database.private.dump').open('rb') as archive:
            result = subprocess.run(['docker', 'exec', '-i', container('db', TARGET), 'pg_restore', '-U', 'supabase_admin', '-d', 'template1', '--create', '--clean', '--if-exists', '--exit-on-error'], env=env(), stdin=archive, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        require(result.returncode == 0, 'Full database recovery failed; raw output withheld.')
        # Storage container is stopped; extract into its existing named volume via
        # the owned database image and Docker volumes-from, without deleting it.
        command = storage_command(TARGET, extract=True)
        with (DEST / 'storage.private.tar.gz').open('rb') as archive:
            result = subprocess.run(command, env=env(), stdin=archive, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        require(result.returncode == 0, 'Actual Storage byte recovery failed.')
        mark(TARGET, restored=True)
        expected = json.loads((DEST / 'source-fingerprint.private.json').read_text())
        actual = fingerprint(TARGET)
        require(actual == expected, 'Restored table, Auth, migration, RLS or grant fingerprints differ.')
        success = True
        report = {'format': 'erpx_local_recovery_report_v1', 'passed': True, 'sourceProject': SOURCE, 'targetProject': TARGET, 'restoredAt': datetime.now(timezone.utc).isoformat(), 'databaseAndBytesRecoverySeconds': round(time.monotonic() - started, 3), 'tablesMatched': len(actual['tables']), 'authHashesMatched': True, 'storageMetadataMatched': True, 'storagePhysicalArchiveRestored': True, 'catalogPoliciesGrantsMatched': True, 'globalRolePasswordsCopied': False, 'applicationVerification': 'pending_real_login_storage_and_replay'}
        (DEST / 'recovery-report.json').write_text(json.dumps(report, indent=2))
        print(json.dumps(report))
    finally:
        if paused:
            run(['docker', 'start', *paused])
        if not success:
            print(json.dumps({'passed': False, 'recoveryProjectOnly': TARGET, 'sourceDatabaseReplaced': False}), file=sys.stderr)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation', nargs='?', default='plan', choices=['plan','prepare','start','status','backup','restore'])
    args = parser.parse_args()
    if args.operation == 'plan':
        print(json.dumps({'mode': 'offline_plan', 'sourceProject': SOURCE, 'recoveryProject': TARGET, 'hostedRequests': False, 'writesPerformed': False, 'configRead': False}))
        return
    {'prepare': prepare, 'start': start, 'status': status, 'backup': backup, 'restore': restore}[args.operation]()


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(runtime.sanitize(str(error)), file=sys.stderr)
        sys.exit(1)
