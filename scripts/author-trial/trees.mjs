// The trees asked for, in the runner's temp folder, with its own server code.
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SHAS = { now: 'aaf4d71a5490f402a88cbcdc02d229f97eb714cc', before: 'c26ed131f26d59f7f193dcb271221cf90e05ac47' };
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
  // The same measuring on the commit before; its layouts differ at some widths, so there it only tells the numbers.
  const air = 'scripts/dev-columns-air.test.mjs';
  writeFileSync(join(found.before.dir, air), readFileSync(join(found.now.dir, air), 'utf8').replace(/^      equal\(shown.*\n/m, ''));
  return found;
}
