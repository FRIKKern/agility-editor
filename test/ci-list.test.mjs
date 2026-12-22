import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan, JOBS, CAP } from '../scripts/ci-list.mjs';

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

test('a job over the cap is refused', () => {
  JOBS.push({ name: 'slow', run: 'x', minutes: CAP + 1 });
  try { assert.throws(() => plan(null), /over the 15-minute cap/); } finally { JOBS.pop(); }
});

test('a run holds 4 jobs at once, a PR push cancels only its own older run, and main never cancels', async () => {
  const { readFileSync } = await import('node:fs');
  const { parse } = await import('../scripts/lib/yaml-subset.mjs');
  const pr = parse(readFileSync('.github/workflows/pr.yml', 'utf8'));
  const main = parse(readFileSync('.github/workflows/main.yml', 'utf8'));
  for (const wf of [pr, main]) assert.equal(String(wf.jobs.run.strategy['max-parallel']), '4');
  assert.match(pr.concurrency.group, /github\.event\.pull_request\.number/);
  assert.equal(String(pr.concurrency['cancel-in-progress']), 'true');
  assert.match(main.concurrency.group, /github\.run_id/);
  assert.equal(String(main.concurrency['cancel-in-progress']), 'false');
});
