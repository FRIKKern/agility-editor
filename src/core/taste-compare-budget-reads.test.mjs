// The step cap holds while an object's own keys are first read, Symbol keys included, and the depth cap holds while a
// capture is copied: either stops the call with a TasteReadError naming the capture, never a quiet verdict.
import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateTasteComparison } from './taste-compare.js';
import { MAX_DEPTH, MAX_STEPS, TasteReadError, copyOf, readCall } from './taste-compare-read.js';

/** @typedef {Parameters<typeof evaluateTasteComparison>[0]} Captures */
/** @param {unknown} web @param {unknown} projections */
const compare = (web, projections) => evaluateTasteComparison(/** @type {Captures} */ (web),
  /** @type {Captures} */ (projections));
/** @param {string} code @param {string} path */
const stopped = (code, path) => (/** @type {unknown} */ error) => error instanceof TasteReadError
  && error.name === 'TasteReadError' && error.finding.code === code && error.finding.path === path;

const capture = () => ({ width: 100, height: 100,
  blocks: [{ id: 'one', box: { x: 10, y: 10, w: 80, h: 20, content_w: 70, content_h: 18 } }] });
const all = () => ({ sheet: capture(), wide: capture(), compact: capture() });

test('a list too long to read stops with read-steps at its capture', () => {
  const web = all();
  /** @type {Record<string, unknown>} */ (web.wide).bindings = new Array(MAX_STEPS + 1).fill(0);
  assert.throws(() => compare(web, all()), stopped('read-steps', 'web.wide'));
});

test('a record of Symbol keys alone counts each key against the cap', () => {
  /** @type {Record<symbol, number>} */ const extra = {};
  for (let i = 0; i <= MAX_STEPS; i++) extra[Symbol(`k${i}`)] = i;
  const target = { ...all(), compact: Object.assign(capture(), extra) };
  assert.throws(() => compare(all(), target), stopped('read-steps', 'projections.compact'));
});

test('a value nested deeper than MAX_DEPTH stops with read-depth', () => {
  /** @type {unknown} */ let node = 'leaf';
  for (let i = 0; i < MAX_DEPTH + 2; i++) node = { next: node };
  const target = all();
  /** @type {Record<string, unknown>} */ (target.sheet).bindings = [{ field: 'x', value: node }];
  assert.throws(() => compare(all(), target), stopped('read-depth', 'projections.sheet'));
});

test('a stop kept from another call and thrown by a trap is that trap\'s throw, never this call\'s stop', () => {
  /** @type {unknown} */ let kept;
  /** @type {unknown} */ let node = 'leaf';
  for (let i = 0; i < MAX_DEPTH + 2; i++) node = { next: node };
  readCall((reads) => {
    try { copyOf(reads, node); } catch (error) { kept = error; }
  });
  assert.equal(kept instanceof TasteReadError, false);
  const web = all();
  /** @type {unknown[]} */ (web.sheet.blocks)[0] = new Proxy({}, { ownKeys() { throw kept; } });
  const result = compare(web, all());
  assert.deepEqual(result.comparisons[0].issues.map(({ code }) => code), ['invalid-block-id', 'added-block']);
});
