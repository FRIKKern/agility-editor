// The runner itself: the tree passes; a plant that passes, a missing plant and an empty input each fail the run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const run = (dir, ...args) => spawnSync(process.execPath, [join(dir, 'scripts/check.mjs'), ...args], {
  encoding: 'utf8', env: { ...process.env, AGILITY_ROOT: dir },
});
function copy(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'agility-runner-'));
  try {
    cpSync(root, dir, { recursive: true, filter: (s) => !s.includes('/.git') && !s.includes('node_modules') });
    return fn(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('every check passes on the tree and fails on its plant', () => {
  const r = run(root);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /check: all \d+ passed/);
});

test('a slow check does not count against a fast sibling’s budget', () => copy((dir) => {
  const checks = join(dir, 'scripts/checks');
  for (const name of ['fast', 'slow']) mkdirSync(join(checks, name, 'plant'), { recursive: true });
  // Load fast first and let slow start during fast's yield if the runner starts both checks together.
  writeFileSync(join(checks, 'fast.mjs'), `
    export default {
      name: 'fast', budgetMs: 100, plantExpect: [/x/],
      async run(root) {
        await import('./slow.mjs');
        await new Promise(setImmediate);
        return { inputs: 1, failures: root === process.env.AGILITY_ROOT ? [] : ['x'] };
      },
    };
  `);
  writeFileSync(join(checks, 'slow.mjs'), `
    import './fast.mjs';
    export default {
      name: 'slow', budgetMs: 1000, plantExpect: [/x/],
      run(root) {
        if (root !== process.env.AGILITY_ROOT) return { inputs: 1, failures: ['x'] };
        const end = performance.now() + 150;
        while (performance.now() < end) {}
        return { inputs: 1, failures: [] };
      },
    };
  `);
  const r = run(dir, 'fast', 'slow');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /check: all 2 passed/);
}));

test('a plant that passes fails the run', () => copy((dir) => {
  writeFileSync(join(dir, 'scripts/checks/no-third-party/plant/make.mjs'),
    "import { writeFileSync } from 'node:fs'; export default (d) => writeFileSync(d + '/clean.txt', 'clean');");
  const r = run(dir, 'no-third-party');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no-third-party: its plant passes/);
}));

test('a plant that reads nothing fails the run', () => copy((dir) => {
  for (const f of ['package.json', 'package-lock.json']) rmSync(join(dir, 'scripts/checks/pins/plant', f));
  const r = run(dir, 'pins');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /pins: its plant reads nothing/);
}));

test('a plant that fails for another reason than the expected one fails the run', () => copy((dir) => {
  rmSync(join(dir, 'scripts/checks/provenance/plant/src/c.mjs'));
  const r = run(dir, 'provenance');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /provenance: its plant does not produce the failure .*malformed/);
}));

test('a check with no plant fails the run', () => copy((dir) => {
  rmSync(join(dir, 'scripts/checks/no-third-party'), { recursive: true });
  const r = run(dir, 'no-third-party');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no plant/);
}));

test('a check that reads nothing fails unless it declares emptyOk', () => copy((dir) => {
  mkdirSync(join(dir, 'scripts/checks/empty/plant'), { recursive: true });
  writeFileSync(join(dir, 'scripts/checks/empty.mjs'),
    "export default { name: 'empty', budgetMs: 1000, plantExpect: [/x/], " +
    "run: (r) => r.includes('plant') ? { inputs: 1, failures: ['x'] } : { inputs: 0, failures: [] } };");
  const r = run(dir, 'empty');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /empty: read nothing/);
}));

test('no checks at all fails', () => copy((dir) => {
  rmSync(join(dir, 'scripts/checks'), { recursive: true });
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no checks found/);
}));

test('a check that never finishes is stopped', () => copy((dir) => {
  mkdirSync(join(dir, 'scripts/checks/hang/plant'), { recursive: true });
  writeFileSync(join(dir, 'scripts/checks/hang.mjs'),
    "export default { name: 'hang', budgetMs: 50, plantExpect: [/x/], " +
    "run: () => new Promise(() => {}) };");
  const r = run(dir, 'hang');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /hang: stopped after 150 ms/);
}));
