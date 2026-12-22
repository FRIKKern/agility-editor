// The trees asked for, in the runner's temp folder, with its own server code.
import { execFileSync } from 'node:child_process';
import { symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SHAS = { now: '4c7c320a20ab71222b13722139c2f1276a029242', main: '744989923479fb8be3639c73566e229ed7391244' };
const JUDGE = '744989923479fb8be3639c73566e229ed7391244';
export async function trees() {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (...args) => execFileSync('git', ['-c', 'credential.helper=', ...args], { env, stdio: 'inherit' });
  const found = {};
  for (const [name, sha] of Object.entries(SHAS)) {
    const dir = join(tmpdir(), `tree-${name}`);
    git('fetch', '--depth', '1', 'origin', sha, JUDGE);
    git('worktree', 'add', '--detach', dir, sha);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    // The page as it will be, with the judge from its own branch.
    if (name === 'now') git('-C', dir, 'checkout', JUDGE, '--', 'judge/browser/m3-derived-default.mjs');
    found[name] = { dir, ...await import(join(dir, 'scripts/dev.mjs')) };
  }
  return found;
}
