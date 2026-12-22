// Main as it was and the branch keep-the-look, side by side in the runner's temp folder, each with its own server code.
import { execFileSync } from 'node:child_process';
import { copyFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SHAS = { before: 'ba05afc730f7a2fb20bc5daf416e4d3d8f7b206c', after: 'f69bc0027990777858ab984268f29dba098eddbf' };
const TEST = 'scripts/dev-keep-the-look.test.mjs';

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
  copyFileSync(join(found.after.dir, TEST), join(found.before.dir, TEST));
  for (const [name, { dir }] of Object.entries(found)) {
    console.log(`=== the browser test on ${name}`);
    try {
      execFileSync('node', ['--test', TEST], { cwd: dir, stdio: 'inherit',
        env: { ...process.env, AGILITY_EVIDENCE_DIR: resolve('trial-out', `test-${name}`) } });
      console.log(`=== ${name}: green`);
    } catch { console.log(`=== ${name}: RED`); }
  }
  return found;
}
