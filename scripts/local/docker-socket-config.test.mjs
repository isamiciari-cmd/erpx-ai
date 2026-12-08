import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withLocalDockerSocket } from './docker-socket-config.mjs';

const socket = '/var/run/docker.sock';
const socketBindings = host => (host.Binds || []).filter(value => value.includes(':' + socket)).length + (host.Mounts || []).filter(value => value.Target === socket).length;

test('Windows missing socket receives one readonly bind and unrelated host configuration is preserved', () => {
  const original = { Binds: ['owned_logs:/logs:ro'], PortBindings: { '8000/tcp': [{ HostIp: '127.0.0.1', HostPort: '56321' }] } };
  const result = withLocalDockerSocket(original);
  assert.equal(socketBindings(result), 1);
  assert.ok(result.Binds.includes(socket + ':' + socket + ':ro'));
  assert.deepEqual(result.PortBindings, original.PortBindings);
  assert.deepEqual(original.Binds, ['owned_logs:/logs:ro']);
});

test('Linux existing bind is reused without a duplicate and is idempotent', () => {
  for (const suffix of ['', ':ro', ':rw', ':ro,z']) {
    const result = withLocalDockerSocket({ Binds: [socket + ':' + socket + suffix] });
    assert.equal(socketBindings(result), 1);
    assert.ok(result.Binds[0].split(':').at(-1).split(',').includes('ro'));
    assert.deepEqual(withLocalDockerSocket(result), result);
  }
});

test('Linux structured mount is retained as a readonly bind without adding Binds', () => {
  const result = withLocalDockerSocket({ Mounts: [{ Type: 'bind', Source: socket, Target: socket, ReadOnly: false }, { Type: 'volume', Source: 'owned_logs', Target: '/logs' }] });
  assert.equal(socketBindings(result), 1);
  assert.deepEqual(result.Binds, []);
  assert.equal(result.Mounts[0].ReadOnly, true);
  assert.equal(result.Mounts[1].Source, 'owned_logs');
});

test('duplicate verified representations collapse to one without dropping unrelated mounts', () => {
  const result = withLocalDockerSocket({ Binds: [socket + ':' + socket + ':ro'], Mounts: [{ Type: 'bind', Source: socket, Target: socket }, { Type: 'volume', Source: 'owned_logs', Target: '/logs' }] });
  assert.equal(socketBindings(result), 1);
  assert.equal(result.Mounts.length, 1);
});

test('foreign sources or named volumes at the socket target are refused', () => {
  for (const host of [{ Binds: ['/other/file:' + socket + ':ro'] }, { Mounts: [{ Type: 'bind', Source: '/other/file', Target: socket }] }, { Mounts: [{ Type: 'volume', Source: 'other', Target: socket }] }]) assert.throws(() => withLocalDockerSocket(host));
});
