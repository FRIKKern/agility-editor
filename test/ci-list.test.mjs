import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { plan, JOBS, CAP, PLACES } from '../scripts/ci-list.mjs';

test('every job fits the cap and has a command', () => {
  assert.ok(JOBS.length > 0, 'an empty list fails');
  for (const j of JOBS) { assert.ok(j.minutes > 0 && j.minutes <= CAP, j.name); assert.ok(j.run, j.name); }
});

test('main runs everything, including the judge', () => {
  assert.equal(plan(null).judge, true);
  assert.deepEqual(plan(null).matrix.include.map((j) => j.name), JOBS.map((j) => j.name));
});

test('every PR and main run the pinned Fluid proof once', () => {
  for (const changed of [null, ['docs/SEAMS.md']]) {
    const jobs = plan(changed).matrix.include;
    assert.equal(jobs.filter(({ run }) => run === 'node --test scripts/dev-m2-fluid.mjs').length, 1);
  }
});

test('a PR runs the judge only when it touches src, feel or judge', () => {
  assert.equal(plan(['docs/SEAMS.md', 'scripts/check.mjs']).judge, false);
  assert.equal(plan(['src/model/block.js']).judge, true);
  assert.equal(plan(['feel/laws.json']).judge, true);
});

test('a draft runs checks and the tests near its change, under names that no full run has', () => {
  const parts = [['src/a.test.mjs', 'src/b.test.mjs'], ['src/c.test.mjs']];
  const { matrix } = plan(['src/a.js'], { parts, own: [] });
  const [checks, ...tests] = matrix.include;
  assert.equal(checks, JOBS.find((j) => j.name === 'checks'));
  assert.deepEqual(tests.map((j) => j.run),
    parts.map((files) => `node scripts/ci-tests.mjs files ${files.join(' ')}`));
  assert.ok(tests.every((j) => PLACES.includes(j.place) && !JOBS.some(({ name }) => name === j.name)));
  const names = (/** @type {string[]} */ own) => plan([], { parts: [], own }).matrix.include.map((j) => j.name);
  assert.deepEqual(names([]), ['checks'], 'also when no test is near');
  assert.deepEqual(names(['Fluid section box law']), ['checks', 'Fluid section box law'],
    'and a job of the list');
  assert.deepEqual(plan(['src/a.js'], null).matrix.include, JOBS, 'and the whole list where the tests can not be told');
});

test('drafts after one another take the thirteen places of the parts in turn', () => {
  const two = [['a.test.mjs'], ['b.test.mjs']];
  const places = (/** @type {number} */ run, parts = two) => plan([], { parts, own: [] }, run).matrix.include
    .filter(({ name }) => name.startsWith('draft tests ')).map((j) => j.place);
  const ofParts = JOBS.filter(({ name }) => name.startsWith('tests ')).map((j) => j.place);
  assert.equal(ofParts.length, 13);
  for (const first of [0, 1, 4321]) {
    const six = Array.from({ length: 6 }, (_, i) => places(first + i)).flat();
    assert.equal(new Set(six).size, 12, `six drafts after one another never share a place, from run ${first}`);
    const taken = Array.from({ length: 13 }, (_, i) => places(first + i)).flat();
    assert.deepEqual(taken.sort((a, b) => a - b), ofParts.flatMap((place) => [place, place]),
      `each twice, in thirteen drafts of two parts from run ${first}`);
  }
  assert.deepEqual([places(12, [['a.test.mjs']]), places(13, [['a.test.mjs']])], [[13], [1]], 'and around again');
});

test('the plan command places a draft by the number that GitHub gives the run', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-list-')), changed = join(dir, 'changed');
  try {
    writeFileSync(changed, 'test/ci-list.test.mjs');
    const env = { ...process.env, DRAFT: 'true', GITHUB_RUN_NUMBER: '4', GITHUB_OUTPUT: '' };
    const said = execFileSync(process.execPath, ['scripts/ci-list.mjs', 'plan', changed], { env, encoding: 'utf8' });
    const { include } = JSON.parse(said.split('\n')[0].replace('matrix=', ''));
    const places = include.filter((j) => j.name.startsWith('draft tests ')).map((j) => j.place);
    assert.ok(places.length > 0, 'the changed test is run');
    assert.deepEqual(places, places.map((_, i) => 4 * places.length + i + 1));
  } finally { rmSync(dir, { recursive: true }); }
});

test('a draft has no gate, and marking it ready starts a run', async () => {
  const { readFileSync } = await import('node:fs');
  const { parse } = await import('../scripts/lib/yaml-subset.mjs');
  const { jobs, on } = parse(readFileSync('.github/workflows/pr.yml', 'utf8'));
  assert.equal(jobs.gate.name, "${{ github.event.pull_request.draft && 'draft, not a full run' || 'gate' }}");
  assert.equal(jobs.plan.steps.find((s) => s.id === 'plan').env.DRAFT, '${{ github.event.pull_request.draft }}');
  assert.deepEqual(on.pull_request.types, ['opened', 'synchronize', 'reopened', 'ready_for_review']);
});

test('a job over the cap is refused', () => {
  JOBS.push({ name: 'slow', run: 'x', minutes: CAP + 1, place: 1 });
  try { assert.throws(() => plan(null), /over the 15-minute cap/); } finally { JOBS.pop(); }
});

test('a job without a place is refused, and every place has a job', () => {
  assert.deepEqual([...new Set(JOBS.map((j) => j.place))].sort((a, b) => a - b), PLACES);
  assert.equal(PLACES.length, 16, 'agility holds 16 hosted jobs at once');
  JOBS.push(/** @type {any} */ ({ name: 'stray', run: 'x', minutes: 1 }));
  try { assert.throws(() => plan(null), /in none of the 16 places: stray/); } finally { JOBS.pop(); }
});

test('no two long jobs share a place', () => {
  const long = JOBS.filter((j) => j.minutes > 10);
  assert.ok(long.some((j) => j.name.startsWith('tests ')), 'no parts fails');
  for (const job of long) assert.deepEqual(long.filter((j) => j.place === job.place), [job], job.name);
});

test('jobs wait in one line per place, a PR push cancels its own older run, and on main the newest waits', async () => {
  const { readFileSync } = await import('node:fs');
  const { parse } = await import('../scripts/lib/yaml-subset.mjs');
  const pr = parse(readFileSync('.github/workflows/pr.yml', 'utf8'));
  const main = parse(readFileSync('.github/workflows/main.yml', 'utf8'));
  // The same groups in both files, so the places are the whole repository's; `queue: max` cancels nobody who waits.
  for (const wf of [pr, main]) {
    assert.deepEqual(wf.jobs.run.concurrency,
      { group: 'agility-place-${{ matrix.place }}', 'cancel-in-progress': 'false', queue: 'max' });
  }
  assert.match(pr.concurrency.group, /github\.event\.pull_request\.number/);
  assert.equal(String(pr.concurrency['cancel-in-progress']), 'true');
  // No `queue: max` here: GitHub then keeps one run waiting, the newest. A second attempt is in a group of its own.
  assert.deepEqual(Object.keys(main.concurrency), ['group', 'cancel-in-progress']);
  assert.equal(main.concurrency.group,
    "${{ github.workflow }}-${{ github.run_attempt == 1 && 'newest' || github.run_id }}");
  assert.equal(String(main.concurrency['cancel-in-progress']), 'false');
});
