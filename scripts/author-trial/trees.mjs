// Main and #958's head side by side, each with its own dev server code, fetched into the runner's temp folder.
import { execFileSync } from 'node:child_process';
import { symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SHAS = { main: '2f045897e54a3f83cb98cc324f9194289885a847', 958: 'ef9238c7860493a15498801215913a59cbce5ede' };

export async function trees() {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (...args) => execFileSync('git', ['-c', 'credential.helper=', ...args], { env, stdio: 'inherit' });
  const paper = join(tmpdir(), 'paper-editor.js');
  const found = {};
  for (const [name, sha] of Object.entries(SHAS)) {
    const dir = join(tmpdir(), `tree-${name}`);
    git('fetch', '--depth', '1', 'origin', sha);
    git('worktree', 'add', '--detach', dir, sha);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    if (name === '958') execFileSync('node', ['scripts/paper-editor-fetch.mjs', paper], { cwd: dir, stdio: 'inherit' });
    found[name] = await import(join(dir, 'scripts/dev.mjs'));
  }
  // Only #958 reads this: the shared text editor it writes in.
  process.env.AGILITY_PAPER_EDITOR = paper;
  return found;
}
