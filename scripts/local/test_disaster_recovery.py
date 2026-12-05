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
