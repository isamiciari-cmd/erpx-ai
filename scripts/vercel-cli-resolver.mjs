import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

export function resolveVercelCli(root) {
  const packageRoot = path.join(root, 'node_modules', 'vercel');

  const metadata = JSON.parse(
    readFileSync(path.join(packageRoot, 'package.json'), 'utf8'),
  );

  const entry =
    typeof metadata.bin === 'string'
      ? metadata.bin
      : metadata.bin?.vercel;

  if (typeof entry !== 'string' || !entry) {
    throw new Error('Vercel CLI entry point is not declared.');
  }

  const cli = path.resolve(packageRoot, entry);
  const relative = path.relative(packageRoot, cli);

  if (
    relative === '..' ||
    relative.startsWith('..' + path.sep) ||
    path.isAbsolute(relative) ||
    !existsSync(cli)
  ) {
    throw new Error('Invalid Vercel CLI entry point.');
  }

  return cli;
}
