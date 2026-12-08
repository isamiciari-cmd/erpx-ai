import assert from 'node:assert/strict';

const socket = '/var/run/docker.sock';

/** Preserve unrelated mounts and reuse only the verified local daemon socket. */
export function withLocalDockerSocket(configuration) {
  const host = structuredClone(configuration);
  let retained = false;
  host.Binds = (host.Binds || []).flatMap(binding => {
    const match = binding.match(/^(.*):\/var\/run\/docker\.sock(?::([^:]*))?$/);
    if (!match) return [binding];
    assert.equal(match[1], socket, 'Unexpected Docker socket bind source.');
    if (retained) return [];
    retained = true;
    const options = (match[2] || '').split(',').filter(value => value && value !== 'rw' && value !== 'ro');
    return [socket + ':' + socket + ':' + [...options, 'ro'].join(',')];
  });
  if (host.Mounts) host.Mounts = host.Mounts.flatMap(mount => {
    if (mount.Target !== socket) return [mount];
    assert.equal(mount.Type, 'bind', 'Unexpected Docker socket mount type.');
    assert.equal(mount.Source, socket, 'Unexpected Docker socket mount source.');
    if (retained) return [];
    retained = true;
    return [{ ...mount, ReadOnly: true }];
  });
  if (!retained) host.Binds.push(socket + ':' + socket + ':ro');
  return host;
}
