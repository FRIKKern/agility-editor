// The trees asked for, in the runner's temp folder, with its own server code.
import { execFileSync } from 'node:child_process';
import { symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SHAS = { now: 'b320e5010d148b6bdf7e4d15ead141b3d94ebd09', base: 'aefbda7474aefd84aa97d3bdb345fa4b45d79861', look: '3c95c5a2136c2b9548a18c16a55e446d47820c60' };
export async function trees() {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (...args) => execFileSync('git', ['-c', 'credential.helper=', ...args], { env, stdio: 'inherit' });
  const found = {};
  for (const [name, sha] of Object.entries(SHAS)) {
    const dir = join(tmpdir(), `tree-${name}`);
    git('fetch', '--depth', '1', 'origin', sha);
    git('worktree', 'add', '--detach', dir, sha);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    found[name] = { dir, ...await import(join(dir, 'scripts/dev.mjs')) };
  }
  return found;
}
