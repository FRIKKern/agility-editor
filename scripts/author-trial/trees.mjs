// The trees asked for, in the runner's temp folder, with its own server code.
import { execFileSync } from 'node:child_process';
import { cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SHAS = { now: '664e8ab43efc529655aa8b9247f64a2044d57578' };
export async function trees() {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (...args) => execFileSync('git', ['-c', 'credential.helper=', ...args], { env, stdio: 'inherit' });
  const found = {};
  for (const [name, sha] of Object.entries(SHAS)) {
    const dir = join(tmpdir(), `tree-${name}`);
    git('fetch', '--depth', '1', 'origin', sha);
    git('worktree', 'add', '--detach', dir, sha);
    cpSync(resolve('node_modules'), join(dir, 'node_modules'), { recursive: true, verbatimSymlinks: true });
    found[name] = { dir, ...await import(join(dir, 'scripts/dev.mjs')) };
  }
  return found;
}
