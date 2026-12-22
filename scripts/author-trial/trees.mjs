// The trees asked for, in the runner's temp folder, with its own server code.
import { execFileSync } from 'node:child_process';
import { symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SHAS = { now: 'e124a256400c6cfeed5616bfd4ec40843a9e9c15', before: '94d3f2c76873f53d9cabac4c1f6d898d8b0fb091', main: 'a71dd5d27735551f8e6b7ade3f849f4cd607c848' };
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
