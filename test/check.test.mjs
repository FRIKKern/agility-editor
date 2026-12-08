// The runner itself: the tree passes; a plant that passes, a missing plant and an empty input each fail the run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const runWithEnv = (dir, env, ...args) => spawnSync(process.execPath, [join(dir, 'scripts/check.mjs'), ...args], {
  encoding: 'utf8', env: { ...process.env, AGILITY_ROOT: dir, ...env },
});
const run = (dir, ...args) => runWithEnv(dir, {}, ...args);

async function withRoot(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'agility-runner-'));
  try { return await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

function copy(fn) {
  return withRoot((dir) => {
    cpSync(root, dir, { recursive: true, filter: (s) => !s.includes('/.git') && !s.includes('node_modules') });
    return fn(dir);
  });
}

function withChecks(modules, fn) {
  return withRoot((dir) => {
    const checks = join(dir, 'scripts/checks');
    mkdirSync(checks, { recursive: true });
    cpSync(join(root, 'scripts/check.mjs'), join(dir, 'scripts/check.mjs'));
    for (const [name, source] of Object.entries(modules)) {
      mkdirSync(join(checks, name, 'plant'), { recursive: true });
      writeFileSync(join(checks, `${name}.mjs`), source);
    }
    return fn(dir);
  });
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

const next = `
  export default {
    name: 'next', budgetMs: 500, plantExpect: [/x/],
    async run(root) {
      if (root !== process.env.AGILITY_ROOT) return { inputs: 1, failures: ['x'] };
      await new Promise((resolve) => setTimeout(resolve, 250));
      return { inputs: 1, failures: [] };
    },
  };
`;

function assertFailureAndNext(r, message) {
  assert.equal(r.status, 1, r.stderr + r.stdout);
  assert.deepEqual(r.stderr.split('\n').filter((line) => line.startsWith('FAIL ')), [message]);
  assert.match(r.stdout, /^ok   next \(1 inputs, \d+ ms\)$/m);
  assert.match(r.stdout, /^check: 1 of 2 failed$/m);
}

const spin = `
  const end = performance.now() + 6000;
  while (performance.now() < end) {}
`;
for (const [label, runBody] of [
  ['synchronous overrun', spin],
  ['queued callback', `
    setTimeout(() => {
      writeFileSync(process.env.AGILITY_ROOT + '/late', 'ran');
      ${spin}
    }, 220);
    return new Promise(() => {});
  `],
]) {
  test(`a timed-out ${label} is terminated before the next check`, () => withChecks({
    late: `
      import { writeFileSync } from 'node:fs';
      export default {
        name: 'late', budgetMs: 50, plantExpect: [/x/],
        run() {
          writeFileSync(process.env.AGILITY_ROOT + '/started', 'ran');
          ${runBody}
          return { inputs: 1, failures: [] };
        },
      };
    `,
    next,
  }, (dir) => {
    const start = performance.now();
    const r = run(dir);
    const elapsed = performance.now() - start;
    assertFailureAndNext(r, 'FAIL late: stopped after 150 ms (three times its budget)');
    assert.ok(existsSync(join(dir, 'started')));
    assert.ok(!existsSync(join(dir, 'late')));
    assert.ok(elapsed < 4000, `both checks took ${elapsed} ms`);
  }));
}

test('a timed-out plant setup leaves no temporary directory', () => withChecks({
  generated: `
    export default {
      name: 'generated', budgetMs: 100, plantExpect: [/x/],
      run: () => ({ inputs: 1, failures: [] }),
    };
  `,
  next,
}, (dir) => {
  const marker = join(dir, 'plant-path');
  writeFileSync(join(dir, 'scripts/checks/generated/plant/make.mjs'), `
    import { writeFileSync } from 'node:fs';
    export default (dir) => {
      writeFileSync(${JSON.stringify(marker)}, dir);
      return new Promise(() => {});
    };
  `);
  const r = run(dir);
  assertFailureAndNext(r, 'FAIL generated: stopped after 300 ms (three times its budget)');
  assert.ok(!existsSync(readFileSync(marker, 'utf8')));
}));

test('a rejection without an Error is reported and the next check runs', () => withChecks({
  bad: `
    export default {
      name: 'bad', budgetMs: 100, plantExpect: [/x/],
      run: () => Promise.reject(null),
    };
  `,
  next,
}, (dir) => assertFailureAndNext(run(dir), 'FAIL bad.mjs: threw: null')));

test('an unsettled top-level await is reported and the next check runs', () => withChecks({
  bad: 'await new Promise(() => {});',
  next,
}, (dir) => {
  assertFailureAndNext(run(dir), 'FAIL bad.mjs: check process exited with code 13 before reporting a result');
}));

const fastNext = `
  export default {
    name: 'next', budgetMs: 100, plantExpect: [/x/],
    run: (root) => ({ inputs: 1, failures: root === process.env.AGILITY_ROOT ? [] : ['x'] }),
  };
`;

for (const [command, budget, script] of [
  ['spawnSync', 20, 'setTimeout(() => {}, 700)'],
  ['execFile', 15, "setTimeout(() => require('node:fs').writeFileSync(process.argv[1], 'ran'), 120)"],
]) {
  test(`a timed-out check stops its ${command} subprocess`, { skip: process.platform === 'win32' }, () => withChecks({
    late: `
      import { ${command} } from 'node:child_process';
      import { writeFileSync } from 'node:fs';
      import { join } from 'node:path';
      export default {
        name: 'late', budgetMs: ${budget}, plantExpect: [/x/],
        run(root) {
          writeFileSync(join(root, 'started'), String(Date.now()));
          ${command}(process.execPath, ['-e', ${JSON.stringify(script)}, join(root, 'late')]);
          writeFileSync(join(root, 'spawn-returned'), 'yes');
          return new Promise(() => {});
        },
      };
    `,
    next: fastNext,
  }, async (dir) => {
    const r = run(dir);
    assertFailureAndNext(r, `FAIL late: stopped after ${3 * budget} ms (three times its budget)`);
    const elapsed = Date.now() - Number(readFileSync(join(dir, 'started'), 'utf8'));
    if (command === 'spawnSync') {
      assert.ok(elapsed < 650, `the runner took ${elapsed} ms after starting spawnSync`);
      assert.ok(!existsSync(join(dir, 'spawn-returned')));
    } else {
      assert.ok(existsSync(join(dir, 'spawn-returned')));
      await new Promise((resolve) => setTimeout(resolve, 350));
      assert.ok(!existsSync(join(dir, 'late')), 'the subprocess wrote its marker after the cutoff');
    }
  }));
}

test('an import with a live timer hits the loading cutoff and the next check runs', () => withChecks({
  held: 'await new Promise((resolve) => setTimeout(resolve, 2000));',
  next: fastNext,
}, (dir) => {
  const r = runWithEnv(dir, { AGILITY_IMPORT_LIMIT_MS: '250' });
  assertFailureAndNext(r, 'FAIL held.mjs: stopped after 250 ms while loading');
}));
