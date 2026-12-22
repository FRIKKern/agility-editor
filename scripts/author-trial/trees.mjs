// What main will be today and main as it is, side by side, each with its own dev server code, in the runner's temp folder.
import { execFileSync } from 'node:child_process';
import { symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SHAS = { main: '9984fdedf585aba655b62a6bbefcf8baa1028eae', new: '0eabbcc0f3ea49aa46613364c5aa6ad6fefdb033' };

export async function trees() {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (...args) => execFileSync('git', ['-c', 'credential.helper=', ...args], { env, stdio: 'inherit' });
  const found = {};
  for (const [name, sha] of Object.entries(SHAS)) {
    const dir = join(tmpdir(), `tree-${name}`);
    git('fetch', '--depth', '1', 'origin', sha);
    git('worktree', 'add', '--detach', dir, sha);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    found[name] = await import(join(dir, 'scripts/dev.mjs'));
  }
  return found;
}
