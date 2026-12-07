"""Guard regressions; no Docker, network or real archive is used."""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('recovery', Path(__file__).with_name('disaster-recovery.py'))
recovery = importlib.util.module_from_spec(spec)
spec.loader.exec_module(recovery)


class RecoveryGuards(unittest.TestCase):
    def test_final_storage_reuse_requires_exact_previously_verified_file_inventory(self):
        with tempfile.TemporaryDirectory() as folder:
            initial = Path(folder)
            final = initial / 'final'
            final.mkdir()
            files = [{'file':'stub/owned/data','sha256':'a'*64}]
            for directory in [initial, final]: (directory / 'source-storage-files.private.json').write_text(json.dumps(files))
            (initial / 'application-report.json').write_text(json.dumps({'passed':True,'sourceProject':recovery.SOURCE,'targetProject':recovery.TARGET}))
            with patch.object(recovery, 'INITIAL_DEST', initial), patch.object(recovery, 'DEST', final):
                self.assertTrue(recovery.verify_existing_storage(files, False))
                with self.assertRaisesRegex(RuntimeError, 'differ from the exact backup'): recovery.verify_existing_storage([{'file':'other','sha256':'a'*64}], False)
                (initial / 'application-report.json').write_text(json.dumps({'passed':False}))
                with self.assertRaisesRegex(RuntimeError, 'verified prior clone'): recovery.verify_existing_storage(files, False)

    def test_verified_clone_recycling_refuses_changed_business_data(self):
        with tempfile.TemporaryDirectory() as folder:
            initial = Path(folder)
            (initial / 'application-report.json').write_text(json.dumps({'passed':True,'sourceProject':recovery.SOURCE,'targetProject':recovery.TARGET}))
            original = {'tables':[{'table':'public.journal_entries','rows':7,'contentHash':'original'}]}
            changed = {'tables':[{'table':'public.journal_entries','rows':8,'contentHash':'changed'}]}
            (initial / 'source-fingerprint.private.json').write_text(json.dumps(original))
            with patch.object(recovery, 'INITIAL_DEST', initial), patch.object(recovery, 'DEST', initial / 'final'), patch.object(recovery, 'proof'), patch.object(recovery, 'fingerprint', return_value=changed), patch.object(recovery, 'prepare') as prepare, patch.object(recovery, 'stream_cli') as cli:
                with self.assertRaisesRegex(RuntimeError, 'changed business data'): recovery.replay_verified_clone()
                prepare.assert_not_called()
                cli.assert_not_called()

    def test_acl_order_defaults_and_grant_options(self):
        self.assertEqual(recovery.normalized_acl('{postgres=UC/postgres,authenticated=U/postgres}', 'postgres', 'n'), recovery.normalized_acl('{authenticated=U/postgres,postgres=UC/postgres}', 'postgres', 'n'))
        self.assertEqual(recovery.normalized_acl(None, 'postgres', 'n'), recovery.normalized_acl('{postgres=UC/postgres}', 'postgres', 'n'))
        self.assertNotEqual(recovery.normalized_acl(None, 'postgres', 'n'), recovery.normalized_acl('{}', 'postgres', 'n'))
        self.assertNotEqual(recovery.normalized_acl('{authenticated=r/postgres}', 'postgres', 'r'), recovery.normalized_acl('{authenticated=r*/postgres}', 'postgres', 'r'))
        self.assertNotEqual(recovery.normalized_acl(None, 'postgres', 'f'), recovery.normalized_acl('{postgres=X/postgres}', 'postgres', 'f'))

    def test_text_array_cast_is_narrow_and_preserves_literals(self):
        source = "CHECK (status::text = ANY (ARRAY['draft'::character varying, 'O''Brien'::character varying]::text[]))"
        target = "CHECK (status::text = ANY (ARRAY['draft'::character varying::text, 'O''Brien'::character varying::text]))"
        self.assertEqual(recovery.normalized_text_array_cast(source), target)
        self.assertNotEqual(recovery.normalized_text_array_cast(source), target.replace('draft', 'posted'))
        policy = "((status)::text = ANY ((ARRAY['draft'::character varying])::text[]))"
        restored = "((status)::text = ANY (ARRAY[('draft'::character varying)::text]))"
        self.assertEqual(recovery.normalized_text_array_cast(policy), recovery.normalized_text_array_cast(restored))
        unsupported = "ARRAY['draft'::character varying, NULL]::text[]"
        self.assertEqual(recovery.normalized_text_array_cast(unsupported), unsupported)
        dollar = "CHECK(note=$q$ARRAY['draft'::character varying]::text[]$q$)"
        changed = "CHECK(note=$q$ARRAY['draft'::character varying::text]$q$)"
        self.assertEqual(recovery.normalized_text_array_cast(dollar), dollar)
        self.assertNotEqual(recovery.normalized_text_array_cast(dollar), recovery.normalized_text_array_cast(changed))
        quoted = 'CHECK("ARRAY[\'draft\'::character varying]::text[]" = 1)'
        self.assertEqual(recovery.normalized_text_array_cast(quoted), quoted)

    def test_unproved_definition_hash_drift_fails(self):
        from copy import deepcopy
        expression = 'CHECK (amount > 0)'
        value = {'tables': [], 'sequences': [], 'catalogHash': 'one', 'securityHash': 'one', 'security': {'schemas': [], 'relations': [], 'routines': [], 'defaultGrants': [], 'constraints': [['public','example','positive',expression,True]], 'policies': [], 'triggers': []}, 'catalog': {'tables': [{'name': 'example', 'constraints': [{'name':'positive','definition':expression,'definition_hash':'one'}], 'policies':[]}]}}
        altered = deepcopy(value)
        altered['catalog']['tables'][0]['constraints'][0]['definition_hash'] = 'two'
        with self.assertRaisesRegex(RuntimeError, 'Unproved constraint'): recovery.equivalent_fingerprints(value, altered)
        altered = deepcopy(value)
        altered['security']['constraints'][0][3] = 'CHECK (amount >= 0)'
        with self.assertRaisesRegex(RuntimeError, 'security metadata'): recovery.equivalent_fingerprints(value, altered)

    def test_default_plan_performs_no_io(self):
        with patch.object(recovery.sys, 'argv', ['disaster-recovery.py']), patch.object(recovery, 'run', side_effect=AssertionError('Docker must not run')), patch.object(recovery, 'sql', side_effect=AssertionError('SQL must not run')), contextlib.redirect_stdout(io.StringIO()) as output:
            recovery.main()
        result = json.loads(output.getvalue())
        self.assertEqual(result['mode'], 'offline_plan')
        self.assertFalse(result['writesPerformed'])
        self.assertFalse(result['configRead'])

    def owned(self):
        return {'Config': {'Labels': {'com.supabase.cli.project': recovery.TARGET, 'com.supabase.cli.workdir': str(recovery.WORK)}}, 'State': {'Running': True}, 'HostConfig': {'PortBindings': {'5432/tcp': [{'HostIp': '127.0.0.1', 'HostPort': '57322'}]}}}

    def test_container_label_workdir_and_loopback_before_sql(self):
        for change in ['label', 'workdir', 'host', 'port', 'stopped']:
            row = self.owned()
            if change == 'label': row['Config']['Labels']['com.supabase.cli.project'] = 'production'
            if change == 'workdir': row['Config']['Labels']['com.supabase.cli.workdir'] = str(recovery.ROOT)
            if change == 'host': row['HostConfig']['PortBindings']['5432/tcp'][0]['HostIp'] = '0.0.0.0'
            if change == 'port': row['HostConfig']['PortBindings']['5432/tcp'][0]['HostPort'] = '56322'
            if change == 'stopped': row['State']['Running'] = False
            with self.subTest(change=change), patch.object(recovery, 'run', return_value=json.dumps([row])), patch.object(recovery, 'sql') as database:
                with self.assertRaises(RuntimeError): recovery.proof(recovery.TARGET)
                database.assert_not_called()

    def test_nonempty_clone_is_never_restored(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)
            (path / 'backup-manifest.json').write_text(json.dumps({'sourceProject': recovery.SOURCE, 'targetProject': recovery.TARGET, 'syntheticOnly': True}))
            with patch.object(recovery, 'DEST', path), patch.object(recovery, 'proof'), patch.object(recovery, 'sql', return_value='1'), patch.object(recovery, 'services') as service, patch.object(recovery, 'run') as docker:
                with self.assertRaisesRegex(RuntimeError, 'empty and disposable'): recovery.restore()
                service.assert_not_called()
                docker.assert_not_called()

    def test_archive_cannot_change_the_recovery_target(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)
            (path / 'backup-manifest.json').write_text(json.dumps({'sourceProject': recovery.SOURCE, 'targetProject': 'production', 'syntheticOnly': True}))
            with patch.object(recovery, 'DEST', path), patch.object(recovery, 'proof'), patch.object(recovery, 'sql') as database, patch.object(recovery, 'services') as service:
                with self.assertRaisesRegex(RuntimeError, 'provenance'): recovery.restore()
                database.assert_not_called()
                service.assert_not_called()

    def test_cli_table_credentials_are_redacted(self):
        synthetic = 'a' * 32
        self.assertNotIn(synthetic, recovery.runtime.sanitize('│ Access Key │ ' + synthetic + ' │'))
        self.assertNotIn('synthetic-password', recovery.runtime.sanitize('postgresql://postgres:synthetic-password@127.0.0.1:57322/postgres'))


if __name__ == '__main__':
    unittest.main()
