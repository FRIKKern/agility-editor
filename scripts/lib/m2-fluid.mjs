import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const source = 'https://github.com/FRIKKern/fluid-editor.git';
const revision = 'd124a361be8405ed39518224a1f46873c0f3fbf4';

export function gateFiles(names) {
  const files = names.filter(name => name.endsWith('.json'));
  assert.equal(files.length, 23, 'expected all active Gate C traces');
  assert.equal(new Set(files.map(name => name.slice(0, 5))).size, files.length, 'duplicate Fluid trace');
  return files;
}

export function fluidTraces(directory = process.env.FLUID_EDITOR_DIR) {
  const cwd = directory || mkdtempSync(join(tmpdir(), 'agility-gate-c-'));
  const env = { PATH: process.env.PATH, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_NO_REPLACE_OBJECTS: '1' };
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', timeout: 120_000 }).trim();
  try {
    if (!directory) {
      git('init', '--quiet', '--bare');
      git('fetch', '--quiet', '--depth=1', '--no-tags', source, revision);
    }
    assert.equal(git('rev-parse', directory ? 'HEAD' : 'FETCH_HEAD'), revision, 'wrong Fluid revision');
    if (directory) assert.equal(git('status', '--porcelain', '--', 'traces'), '', 'dirty Fluid traces');
    const names = git('ls-tree', '--name-only', `${revision}:traces`).split('\n');
    return gateFiles(names).map(name => {
      const trace = JSON.parse(git('show', `${revision}:traces/${name}`));
      assert.equal(name, `${trace.id}.json`);
      assert.match(trace.id, /^T\d{4}-[a-z0-9-]+$/);
      return trace;
    });
  } finally {
    if (!directory) rmSync(cwd, { recursive: true, force: true });
  }
}
