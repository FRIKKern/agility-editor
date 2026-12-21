// The step cap holds while an object's own keys are first read, not only while values are visited: a list or record
// too large to read stops the call with a RelationsReadError, never a quiet empty batch. So does a chain too deep.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_DEPTH, MAX_STEPS, RelationsReadError } from './relations-read.js';
import { planRelationRepair, suggestRelations } from './relations.js';

/** @typedef {Parameters<typeof planRelationRepair>[0]} Section */
/** @typedef {Parameters<typeof planRelationRepair>[2]} Options */

/** @param {unknown} relations @param {unknown} [wide] */
const section = (relations, wide = { a: { area: [1, 1, 3, 3] }, b: { area: [3, 4, 5, 6] } }) => /** @type {Section} */ (
  /** @type {unknown} */ ({ type: 'section', id: 's1', blocks: [{ type: 'text', id: 'a' }, { type: 'text', id: 'b' }],
    layout: { mode: 'place', frames: { wide: { cols: 8, places: wide }, compact: { cols: 6 } }, relations } }));
/** @param {unknown} options */
const asOptions = (options) => /** @type {Options} */ (options);
const derived = () => ({ a: { area: [1, 1, 3, 3] }, b: { area: [3, 3, 5, 5] } });

/** Whether `error` is a stopped read of `code` at `path`. @param {unknown} error @param {string} code
 * @param {string} path */
const stopped = (error, code, path) => error instanceof RelationsReadError && error.finding.code === code
  && error.finding.path === path;

/** A list of `n` primitives that also holds one string key, so it is no exact list. @param {number} n */
const lying = (n) => Object.assign(new Array(n).fill(0), { extra: 'x' });

test('a lying list too large to read stops with read-steps, not a quiet empty batch', () => {
  const relations = lying(MAX_STEPS + 1);
  const steps = (/** @type {unknown} */ error) => stopped(error, 'read-steps', 'section');
  assert.throws(() => planRelationRepair(section(relations), 'wide'), steps);
  assert.throws(() => suggestRelations(section(relations), 'wide'), steps);
});

test('a record with more keys than the cap stops with read-steps, named by the argument that holds it', () => {
  /** @type {Record<string, number>} */ const wide = {};
  for (let i = 0; i <= MAX_STEPS; i++) wide[`k${i}`] = i;
  assert.throws(() => suggestRelations(section([], wide), 'wide'), (error) => stopped(error, 'read-steps', 'section'));
  const options = asOptions({ ...wide, derived: derived() });
  assert.throws(() => suggestRelations(section([]), 'compact', options),
    (error) => stopped(error, 'read-steps', 'options'));
});

test('a small lying list is still no list, and reads within the cap', () => {
  assert.deepEqual(planRelationRepair(section(lying(1000)), 'wide'), []);
  assert.deepEqual(suggestRelations(section(lying(1000)), 'wide').length > 0, true);
});

test('a chain deeper than MAX_DEPTH stops with a RelationsReadError', () => {
  /** @type {Record<string, unknown>} */ let node = { leaf: 1 };
  for (let i = 0; i < MAX_DEPTH + 4; i++) node = { next: node };
  const relations = [{ rel: 'align', edge: 'top', blocks: ['a', 'b'] }];
  const options = asOptions({ derived: { ...derived(), x: node } });
  assert.throws(() => planRelationRepair(section(relations), 'compact', options),
    (error) => stopped(error, 'read-depth', 'options'));
});
