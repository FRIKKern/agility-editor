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

test('a PR runs the judge only when it touches src, feel or judge', () => {
  assert.equal(plan(['docs/SEAMS.md', 'scripts/check.mjs']).judge, false);
  assert.equal(plan(['src/model/block.js']).judge, true);
  assert.equal(plan(['feel/laws.json']).judge, true);
});

test('a job over the cap is refused', () => {
  JOBS.push({ name: 'slow', run: 'x', minutes: CAP + 1 });
  try { assert.throws(() => plan(null), /over the 15-minute cap/); } finally { JOBS.pop(); }
});
