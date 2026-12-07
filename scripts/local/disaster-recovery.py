"""Full local-only database and Storage recovery rehearsal. Default: offline plan.

The two targets and ports are fixed. No connection argument or hosted operation
exists. Archives include synthetic Auth hashes and are private, ignored files.
"""
import argparse
from copy import deepcopy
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
INITIAL_DEST = DEST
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


def stream_cli(command):
    DEST.mkdir(parents=True, exist_ok=True)
    process = subprocess.Popen(command, cwd=WORK, env=env(), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace')
    with (DEST / 'startup.sanitized.log').open('a', encoding='utf-8') as log:
        for line in process.stdout:
            safe = runtime.sanitize(line)
            log.write(safe)
            log.flush()
            print(safe, end='', flush=True)
    require(process.wait() == 0, 'Recovery CLI operation did not complete.')


def start():
    binary = configuration()
    networks = run(['docker', 'network', 'ls', '--format', '{{.Name}}'], text=True).splitlines()
    if NETWORK not in networks:
        run(['docker', 'network', 'create', '--driver', 'bridge', '--opt', 'com.docker.network.bridge.host_binding_ipv4=127.0.0.1', '--label', 'erpx.disposable.project=' + TARGET, NETWORK])
    stream_cli([binary, 'start', '--workdir', str(WORK), '--network-id', NETWORK, '--yes', '--output-format', 'text'])
    print(json.dumps({'started': True, 'projectId': TARGET, 'next': 'repair-local-containers.mjs --recovery --apply, then disaster-recovery.py status'}))


def replay():
    proof(TARGET)
    require(all(sql(TARGET, 'SELECT count(*) FROM ' + table).strip() == '0' for table in ['auth.users','public.companies','storage.objects']), 'Only a fresh empty recovery target can be replayed.')
    prepare()
    stream_cli([configuration(), 'db', 'reset', '--workdir', str(WORK), '--yes'])
    print(json.dumps({'cleanReplay': True, 'projectId': TARGET, 'migrationFiles': len(list((WORK / 'supabase/migrations').glob('*.sql')))}))


def replay_verified_clone():
    # This separate operation can recycle only the previously verified disposable
    # clone. Fresh-target replay remains strict about zero users/business rows.
    proof(TARGET)
    require(DEST == INITIAL_DEST / 'final', 'Verified-clone replay is reserved for the final archive set.')
    application = json.loads((INITIAL_DEST / 'application-report.json').read_text())
    require(application.get('passed') is True and application.get('sourceProject') == SOURCE and application.get('targetProject') == TARGET, 'A successful original-clone application rehearsal is required.')
    expected = json.loads((INITIAL_DEST / 'source-fingerprint.private.json').read_text())
    current = fingerprint(TARGET)
    public = lambda value: [row for row in value['tables'] if row['table'].startswith('public.')]
    require(public(current) == public(expected), 'The disposable clone contains changed business data; recycling refused.')
    require(storage_files(TARGET) == json.loads((INITIAL_DEST / 'source-storage-files.private.json').read_text()), 'The disposable clone contains changed Storage files; recycling refused.')
    prepare()
    stream_cli([configuration(), 'db', 'reset', '--workdir', str(WORK), '--yes'])
    print(json.dumps({'verifiedCloneReplayed': True, 'projectId': TARGET, 'migrationFiles': len(list((WORK / 'supabase/migrations').glob('*.sql'))), 'initialBackupPreserved': True, 'sourceDatabaseReset': False}))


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


def services(project, stop, include_stopped=False):
    names = run(['docker', 'ps', *(['-a'] if include_stopped else []), '--filter', 'label=com.supabase.cli.project=' + project, '--format', '{{.Names}}'], text=True).splitlines()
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


def storage_files(project):
    command = storage_command(project)
    prefix = command[:command.index('--entrypoint')]
    image = proof(project, marker=False)['Config']['Image']
    # The pinned Postgres image has BusyBox sha256sum, without GNU '-z'. File
    # names are positional parameters, never shell code; delimit records as NUL.
    hash_script = r"""for storage_file do storage_hash=$(sha256sum < "$storage_file") || exit 1; printf '%.64s  %s\000' "$storage_hash" "$storage_file"; done"""
    result = run([*prefix, '--entrypoint', 'find', image, '/mnt', '-type', 'f', '-exec', 'sh', '-c', hash_script, 'erpx-storage-hash', '{}', '+'])
    files = []
    for row in result.split(b'\0'):
        if not row:
            continue
        digest, path = row[:64].decode('ascii'), row[66:].decode('utf-8')
        require(re.fullmatch(r'[a-f0-9]{64}', digest) and path.startswith('/mnt/') and '..' not in path.split('/'), 'Unexpected Storage file fingerprint.')
        files.append({'file': path.removeprefix('/mnt/'), 'sha256': digest})
    return sorted(files, key=lambda item: item['file'])


def normalized_acl(value, owner, kind):
    # These are PostgreSQL 17's built-in acldefault values. NULL ACL is not
    # equivalent to no access: schema owners retain their default UC rights.
    defaults = {'n': 'UC', 'r': 'arwdDxtm', 'p': 'arwdDxtm', 'v': 'arwdDxtm', 'm': 'arwdDxtm', 'S': 'rwU', 'f': 'X'}
    require(kind in defaults and re.fullmatch(r'[A-Za-z_][A-Za-z_0-9]*', owner), 'Unsupported ACL comparison type or owner.')
    if value is None:
        value = '{' + owner + '=' + defaults[kind] + '/' + owner + (',=X/' + owner if kind == 'f' else '') + '}'
    require(isinstance(value, str) and value.startswith('{') and value.endswith('}'), 'Unsupported ACL representation.')
    grants = []
    for item in value[1:-1].split(',') if value != '{}' else []:
        match = re.fullmatch(r'([A-Za-z_0-9]*)=([arwdDxtmXUCcT*]+)/([A-Za-z_][A-Za-z_0-9]*)', item)
        require(match is not None, 'Unsupported ACL identifier or privileges.')
        grantee, rights, grantor = match.groups()
        letters = re.findall(r'([arwdDxtmXUCcT])(\*?)', rights)
        require(''.join(letter + star for letter, star in letters) == rights, 'Malformed ACL privileges.')
        grants.extend((grantee or 'PUBLIC', grantor, letter, bool(star)) for letter, star in letters)
    return sorted(grants)


def normalized_text_array_cast(value):
    if value is None:
        return None
    # pg_dump/parse distributes varchar[] -> text[] binary casts to each string
    # element. Match only explicit string literals, preserving values and order.
    literal = r"'(?:[^']|'')*'"
    # Unsupported lexical forms stay byte-identical. In particular, SQL text
    # inside dollar strings or quoted identifiers must never become a rule.
    if re.search(r'\$[A-Za-z_0-9]*\$|--|/\*|\*/|"|(?<![A-Za-z_0-9])[Ee]\x27', value):
        return value
    def outside_literals(pattern, replacement, text):
        protected = [(match.start(), match.end()) for match in re.finditer(literal, text)]
        return re.sub(pattern, lambda match: match.group(0) if any(start <= match.start() < end for start, end in protected) else replacement(match), text)
    item = literal + r'::character varying'
    value = outside_literals(r'\((' + item + r')\)::text', lambda match: match.group(1) + '::text', value)
    array = r'ARRAY\[(' + item + r'(?:,\s*' + item + r')*)\]'
    replace = lambda match: 'ARRAY[' + re.sub(item, lambda part: part.group(0) + '::text', match.group(1)) + ']'
    value = outside_literals(r'\(' + array + r'\)::text\[\]', replace, value)
    return outside_literals(array + r'::text\[\]', replace, value)


def equivalent_fingerprints(expected, actual):
    require(expected['tables'] == actual['tables'] and expected['sequences'] == actual['sequences'], 'Restored table or sequence contents differ.')
    securities = []
    for source in [expected['security'], actual['security']]:
        data = deepcopy(source)
        for row in data['schemas'] or []: row[2] = normalized_acl(row[2], row[1], 'n')
        for row in data['relations'] or []: row[6] = normalized_acl(row[6], row[3], row[2])
        for row in data['routines'] or []: row[4] = normalized_acl(row[4], row[3], 'f')
        for row in data['defaultGrants'] or []: row[3] = normalized_acl(row[3], row[0], row[2])
        for row in data['constraints'] or []: row[3] = normalized_text_array_cast(row[3])
        for row in data['policies'] or []:
            row[6] = normalized_text_array_cast(row[6])
            row[7] = normalized_text_array_cast(row[7])
        securities.append(data)
    # Raw, unredacted policy/constraint expressions are compared first. This
    # preserves literals, role scopes, grant options, owners, RLS, function body
    # hashes and trigger hashes; a redacted catalog can never authorize a drift.
    require(securities[0] == securities[1], 'Restored security metadata differs: ' + ','.join(key for key in securities[0] if securities[0][key] != securities[1][key]))
    catalogs = [deepcopy(expected['catalog']), deepcopy(actual['catalog'])]
    proven = {'constraints': [], 'policyFields': []}
    for source_table, target_table in zip(catalogs[0]['tables'], catalogs[1]['tables']):
        require(source_table['name'] == target_table['name'], 'Restored table identity differs.')
        table = source_table['name']
        for source_constraint, target_constraint in zip(source_table['constraints'], target_table['constraints']):
            if source_constraint['definition_hash'] != target_constraint['definition_hash']:
                key = ['public', table, source_constraint['name']]
                source_raw = next((row for row in expected['security']['constraints'] if row[:3] == key), None)
                target_raw = next((row for row in actual['security']['constraints'] if row[:3] == key), None)
                require(source_raw and target_raw and source_raw[3] != target_raw[3] and normalized_text_array_cast(source_raw[3]) == normalized_text_array_cast(target_raw[3]), 'Unproved constraint definition hash drift.')
                require(normalized_text_array_cast(source_constraint['definition']) == normalized_text_array_cast(target_constraint['definition']), 'Redacted constraint differs beyond the proved cast.')
                for item in [source_constraint, target_constraint]:
                    item['definition'] = normalized_text_array_cast(item['definition'])
                    item.pop('definition_hash')
                proven['constraints'].append('.'.join(key))
        for source_policy, target_policy in zip(source_table['policies'], target_table['policies']):
            for field, position in [('using', 6), ('with_check', 7)]:
                if source_policy[field + '_hash'] != target_policy[field + '_hash']:
                    key = ['public', table, source_policy['name']]
                    source_raw = next((row for row in expected['security']['policies'] if row[:3] == key), None)
                    target_raw = next((row for row in actual['security']['policies'] if row[:3] == key), None)
                    require(source_raw and target_raw and source_raw[position] != target_raw[position] and normalized_text_array_cast(source_raw[position]) == normalized_text_array_cast(target_raw[position]), 'Unproved policy definition hash drift.')
                    require(normalized_text_array_cast(source_policy[field]) == normalized_text_array_cast(target_policy[field]), 'Redacted policy differs beyond the proved cast.')
                    for item in [source_policy, target_policy]:
                        item[field] = normalized_text_array_cast(item[field])
                        item.pop(field + '_hash')
                    proven['policyFields'].append('.'.join(key) + '.' + field)
    require(catalogs[0] == catalogs[1], 'Restored remaining public catalog metadata differs.')
    return {'effectivePrivilegesMatched': True, 'unredactedConstraintsAndPoliciesMatched': True, 'normalization': ['ACL ordering and PostgreSQL owner defaults', 'Explicit varchar-literal-array to text cast distribution'], 'individuallyProvenDefinitionChanges': proven, 'rawPublicCatalogHashMatched': expected['catalogHash'] == actual['catalogHash'], 'rawSecurityHashMatched': expected['securityHash'] == actual['securityHash']}


def verify_existing_storage(files, retry):
    if not files:
        return False
    expected = json.loads((DEST / 'source-storage-files.private.json').read_text())
    require(files == expected, 'Recovery Storage contains files that differ from the exact backup.')
    if not retry:
        require(DEST == INITIAL_DEST / 'final', 'Initial recovery requires empty Storage.')
        application = json.loads((INITIAL_DEST / 'application-report.json').read_text())
        require(application.get('passed') is True and application.get('sourceProject') == SOURCE and application.get('targetProject') == TARGET, 'Only the verified prior clone can reuse unchanged Storage bytes.')
        require(files == json.loads((INITIAL_DEST / 'source-storage-files.private.json').read_text()), 'Recycled Storage differs from the verified prior snapshot.')
    return True


def backup():
    proof(SOURCE)
    reports = ['local-auth-storage-edge-report.json', 'local-financial-report.json']
    if DEST == INITIAL_DEST / 'final':
        reports += ['local-financial-close-report.json', 'local-settings-guard-report.json']
    for name in reports:
        path = ROOT / '.tmp/infrastructure' / name
        evidence = json.loads(path.read_text()) if path.is_file() else {}
        require(evidence.get('passed') is True and evidence.get('projectId') == SOURCE, 'Complete matching actual local acceptance before recovery backup: ' + name)
    DEST.mkdir(parents=True, exist_ok=True)
    require(not (DEST / 'backup-manifest.json').exists(), 'A recovery backup already exists; retain it and use the existing snapshot.')
    paused = services(SOURCE, stop=False)
    try:
        if paused:
            run(['docker', 'stop', '--time', '10', *paused])
        snapshot = fingerprint(SOURCE)
        files = storage_files(SOURCE)
        runtime.secure_write(DEST / 'source-fingerprint.private.json', json.dumps(snapshot, indent=2))
        runtime.secure_write(DEST / 'source-storage-files.private.json', json.dumps(files, indent=2))
        database = secure_binary(DEST / 'database.private.dump', ['docker', 'exec', container('db', SOURCE), 'pg_dump', '-U', 'supabase_admin', '-d', 'postgres', '--format=custom', '--create'])
        storage = secure_binary(DEST / 'storage.private.tar.gz', storage_command(SOURCE))
        require(fingerprint(SOURCE) == snapshot and storage_files(SOURCE) == files, 'Source changed during the recovery snapshot.')
        manifest = {'format': 'erpx_local_recovery_backup_v1', 'sourceProject': SOURCE, 'targetProject': TARGET, 'capturedAt': datetime.now(timezone.utc).isoformat(), 'syntheticOnly': True, 'database': database, 'storage': storage, 'storageFilesFingerprinted': len(files), 'tablesFingerprinted': len(snapshot['tables']), 'includesAuthHashes': True, 'includesStorageBytes': True, 'includesDatabaseGrantsPoliciesAndHistory': True, 'globalRolePasswordsCopied': False}
        (DEST / 'backup-manifest.json').write_text(json.dumps(manifest, indent=2))
        print(json.dumps(manifest))
    finally:
        if paused:
            run(['docker', 'start', *paused])


def restore(retry=False):
    proof(SOURCE)
    proof(TARGET, marker=not retry)
    manifest = json.loads((DEST / 'backup-manifest.json').read_text())
    require(manifest['sourceProject'] == SOURCE and manifest['targetProject'] == TARGET and manifest['syntheticOnly'], 'Recovery archive provenance mismatch.')
    if retry:
        require(sql(TARGET, "SELECT project_id||'|'||synthetic_only::text FROM private.erpx_local_environment WHERE singleton").strip() in [SOURCE + '|true', TARGET + '|true'], 'A retry requires provenance from the prior owned recovery attempt.')
        expected = json.loads((DEST / 'source-fingerprint.private.json').read_text())
        require(fingerprint(TARGET)['tables'] == expected['tables'], 'A retry can replace only the exact synthetic table contents from the existing backup.')
    else:
        require(all(sql(TARGET, 'SELECT count(*) FROM ' + table).strip() == '0' for table in ['auth.users','public.companies','storage.objects']), 'The recovery target must be empty and disposable.')
    target_files = storage_files(TARGET)
    reused_storage = verify_existing_storage(target_files, retry)
    for entry in [manifest['database'], manifest['storage']]:
        path = DEST / entry['file']
        require(path.parent == DEST and path.name in ['database.private.dump', 'storage.private.tar.gz'] and path.is_file() and not path.is_symlink(), 'Unsafe recovery archive path.')
        with path.open('rb') as content:
            require(hashlib.file_digest(content, 'sha256').hexdigest() == entry['sha256'], 'Recovery archive integrity mismatch.')
    started = time.monotonic()
    paused = services(TARGET, stop=False, include_stopped=True)
    success = False
    try:
        if paused:
            run(['docker', 'stop', '--time', '10', *paused])
        # Only the pinned, empty recovery database is replaced. Source stays live.
        sql(TARGET, "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='postgres' AND pid<>pg_backend_pid();", database='template1')
        with (DEST / 'database.private.dump').open('rb') as archive:
            result = subprocess.run(['docker', 'exec', '-i', container('db', TARGET), 'pg_restore', '-U', 'supabase_admin', '-d', 'template1', '--create', '--clean', '--if-exists', '--exit-on-error'], env=env(), stdin=archive, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        if result.returncode:
            # Only the diagnostic header is retained; never SQL statements or
            # COPY payloads, which can contain Auth hashes and local secrets.
            headings = [line for line in result.stderr.decode('utf-8', errors='replace').splitlines() if line.startswith('pg_restore: error:') or line.startswith('ERROR:')]
            (DEST / 'restore-error.sanitized.log').write_text(runtime.sanitize('\n'.join(headings)) + '\n', encoding='utf-8')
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
        equivalence = equivalent_fingerprints(expected, actual)
        runtime.secure_write(DEST / 'restored-fingerprint.private.json', json.dumps(actual, indent=2))
        require(storage_files(TARGET) == json.loads((DEST / 'source-storage-files.private.json').read_text()), 'Restored Storage file bytes or file inventory differ.')
        success = True
        report = {'format': 'erpx_local_recovery_report_v1', 'passed': True, 'sourceProject': SOURCE, 'targetProject': TARGET, 'restoredAt': datetime.now(timezone.utc).isoformat(), 'databaseAndBytesRecoverySeconds': round(time.monotonic() - started, 3), 'tablesMatched': len(actual['tables']), 'sequencesMatched': len(actual['sequences']), 'authHashesMatched': True, 'storageMetadataMatched': True, 'storagePhysicalArchiveRestored': True, 'allStorageFileHashesMatched': True, 'preExistingKnownStorageBytesReused': reused_storage, 'catalogPoliciesGrantsMatched': True, 'allApplicationSchemaSecurityMatched': True, 'catalogComparison': equivalence, 'retryOfOwnedSyntheticCopy': retry, 'globalRolePasswordsCopied': False, 'applicationVerification': 'pending_real_login_storage_and_replay'}
        (DEST / 'recovery-report.json').write_text(json.dumps(report, indent=2))
        print(json.dumps(report))
    finally:
        if success and paused:
            run(['docker', 'start', *paused])
        if not success:
            print(json.dumps({'passed': False, 'recoveryProjectOnly': TARGET, 'sourceDatabaseReplaced': False}), file=sys.stderr)


def resume():
    proof(TARGET)
    report = json.loads((DEST / 'recovery-report.json').read_text())
    require(report['passed'] and report['sourceProject'] == SOURCE and report['targetProject'] == TARGET, 'Only a verified restored stack may be resumed.')
    names = services(TARGET, stop=False, include_stopped=True)
    if names:
        run(['docker', 'start', *names])
    print(json.dumps({'resumedVerifiedRecoveryServices': len(names), 'projectId': TARGET}))


def main():
    global DEST
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation', nargs='?', default='plan', choices=['plan','prepare','start','replay','replay-verified-clone','status','backup','restore','retry-restore','resume'])
    parser.add_argument('--archive-set', choices=['initial','final'], default='initial')
    args = parser.parse_args()
    if args.archive_set == 'final':
        DEST = INITIAL_DEST / 'final'
    if args.operation == 'plan':
        print(json.dumps({'mode': 'offline_plan', 'sourceProject': SOURCE, 'recoveryProject': TARGET, 'hostedRequests': False, 'writesPerformed': False, 'configRead': False}))
        return
    {'prepare': prepare, 'start': start, 'replay': replay, 'replay-verified-clone': replay_verified_clone, 'status': status, 'backup': backup, 'restore': restore, 'retry-restore': lambda: restore(retry=True), 'resume': resume}[args.operation]()


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(runtime.sanitize(str(error)), file=sys.stderr)
        sys.exit(1)
