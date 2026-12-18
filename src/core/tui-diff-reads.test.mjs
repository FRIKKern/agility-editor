import assert from 'node:assert/strict';
import test from 'node:test';
import { applyTuiPatch, diffTuiFrames, summarizeTuiDiff } from './tui-diff.js';

// Built-ins the helpers below restore with, taken before any test replaces one.
const { defineProperty, deleteProperty, getOwnPropertyDescriptor, ownKeys } = Reflect;
const GLOBAL = globalThis;

/** @param {number} cols @param {number} rows @returns {any} */
function blank(cols, rows) {
  return { viewport: { cols, rows }, cells: Array.from({ length: rows }, () => Array(cols).fill(' ')) };
}

const BEFORE = blank(3, 2);
const AFTER = { ...blank(3, 2), focus: { row: 1, col: 2 } };
AFTER.cells[0][1] = { glyph: 'x', tone: 'accent' };
const PATCH = {
  viewport: { cols: 3, rows: 2 },
  runs: [{ row: 0, col: 1, cells: [{ glyph: 'x', tone: 'accent' }] }],
  metadata: { focus: { row: 1, col: 2 } },
};
const SUMMARY = {
  totalCells: 6, changedCells: 1, changedRows: 1, runCount: 1, metadataChanged: true, empty: false,
};

/** Runs `run` with each [target, key, descriptor] installed, then puts every original descriptor back.
 * @param {[object, PropertyKey, PropertyDescriptor][]} installs @param {() => any} run */
function patched(installs, run) {
  // Indexed reads only: a test may replace the array iterator.
  const saved = installs.map((install) => getOwnPropertyDescriptor(install[0], install[1]));
  try {
    for (let i = 0; i < installs.length; i++) {
      defineProperty(installs[i][0], installs[i][1], { configurable: true, ...installs[i][2] });
    }
    try {
      return { value: run() };
    } catch (error) {
      return { error };
    }
  } finally {
    for (let i = saved.length - 1; i >= 0; i--) {
      if (saved[i]) defineProperty(installs[i][0], installs[i][1], saved[i]);
      else deleteProperty(installs[i][0], installs[i][1]);
    }
  }
}

/** @param {{ error?: any }} outcome @param {Function} Type @param {string} message */
function refused(outcome, Type, message) {
  assert.ok(outcome.error, `expected ${message}`);
  assert.equal(Object.getPrototypeOf(outcome.error), Type.prototype);
  assert.equal(outcome.error.message, message);
}

const allThree = () => ({
  patch: diffTuiFrames(BEFORE, AFTER),
  frame: applyTuiPatch(BEFORE, PATCH),
  summary: summarizeTuiDiff(PATCH),
});

/** @param {any} value */
function sameAsUntouched(value) {
  assert.deepEqual(value.patch, PATCH);
  assert.deepEqual(value.frame, AFTER);
  assert.deepEqual(value.summary, SUMMARY);
}

test('diffs, applies and counts with every built-in it uses replaced after load', () => {
  const thrower = { value() { throw new Error('a replaced built-in ran'); } };
  class Fake {}
  const installs = /** @type {[object, PropertyKey, PropertyDescriptor][]} */ ([
    [Array, 'isArray', { value: () => false }], [Number, 'isSafeInteger', { value: () => false }],
    [Number, 'isFinite', { value: () => false }], [Object, 'hasOwn', { value: () => true }],
    [Object, 'keys', { value: () => [] }], [Object, 'getPrototypeOf', { value: () => null }],
    [Object, 'getOwnPropertyDescriptor', { value: () => undefined }], [Object, 'fromEntries', thrower],
    [Reflect, 'ownKeys', { value: () => [] }], [Reflect, 'getOwnPropertyDescriptor', thrower],
    [Reflect, 'defineProperty', thrower], [Reflect, 'getPrototypeOf', thrower],
    [JSON, 'stringify', { value: () => '"same"' }],
    [Array.prototype, 'push', thrower], [Array.prototype, 'slice', thrower], [Array.prototype, 'every', thrower],
    [Array.prototype, 'map', thrower], [Array.prototype, 'some', thrower], [Array.prototype, 'sort', thrower],
    [Array.prototype, 'entries', thrower], [Array.prototype, Symbol.iterator, thrower],
    [Map.prototype, 'get', thrower], [Map.prototype, 'set', thrower],
    [Set.prototype, 'has', thrower], [Set.prototype, 'add', thrower], [Set.prototype, 'delete', thrower],
    [GLOBAL, 'TypeError', { value: Fake }], [GLOBAL, 'RangeError', { value: Fake }],
  ]);
  const narrow = blank(2, 2), numbered = { ...BEFORE, cells: [[1, ' ', ' '], BEFORE.cells[1]] };
  const outcome = patched(installs, () => {
    const value = allThree();
    let viewport, cell;
    try { diffTuiFrames(BEFORE, narrow); } catch (error) { viewport = error; }
    try { diffTuiFrames(BEFORE, numbered); } catch (error) { cell = error; }
    return { ...value, viewport, cell };
  });
  assert.equal(outcome.error, undefined);
  sameAsUntouched(outcome.value);
  refused({ error: outcome.value.viewport }, RangeError, 'TUI viewport dimensions differ');
  refused({ error: outcome.value.cell }, TypeError,
    'nextFrame.cells[0]: expected one cell per column, each a string or a record with a glyph');
});

test('reads no key a polluted Object.prototype or Array.prototype supplies', () => {
  let reads = 0;
  const trap = (value) => ({ get() { reads++; return value; }, set() { reads++; } });
  const installs = /** @type {[object, PropertyKey, PropertyDescriptor][]} */ ([
    [Object.prototype, 'focus', trap({ row: 9, col: 9 })], [Object.prototype, 'selection', trap({ anchor: 1 })],
    [Object.prototype, 'surface', trap('bogus')], [Object.prototype, 'metadata', trap({ focus: null })],
    [Object.prototype, 'glyph', trap('?')], [Object.prototype, 'row', trap(0)], [Object.prototype, 'col', trap(0)],
    [Array.prototype, '0', trap('?')], [Array.prototype, '1', trap('?')],
  ]);
  const outcome = patched(installs, () => ({ ...allThree(), still: diffTuiFrames(BEFORE, BEFORE) }));
  assert.equal(outcome.error, undefined);
  sameAsUntouched(outcome.value);
  assert.deepEqual(outcome.value.still, { viewport: { cols: 3, rows: 2 }, runs: [] });
  assert.equal(Object.getPrototypeOf(outcome.value.patch.metadata), Object.prototype);
  assert.equal(reads, 0);
});

test('reads a proxied row by descriptor, and refuses a trap throw with a fresh TypeError naming the path', () => {
  let gets = 0, touched = 0;
  const row = new Proxy([' ', ' ', ' '], { get() { gets++; throw new Error('get trap ran'); } });
  assert.deepEqual(diffTuiFrames({ ...BEFORE, cells: [AFTER.cells[0], row] }, AFTER), {
    viewport: PATCH.viewport, runs: [], metadata: PATCH.metadata,
  });
  assert.equal(gets, 0);

  const forged = { get message() { touched++; return 'forged'; }, get name() { touched++; return 'Forged'; } };
  const hostile = new Proxy([' ', ' ', ' '], { ownKeys() { throw forged; } });
  refused(patched([], () => diffTuiFrames(BEFORE, { ...BEFORE, cells: [BEFORE.cells[0], hostile] })),
    TypeError, 'nextFrame.cells.1: cannot be read as JSON data');
  const { proxy, revoke } = Proxy.revocable({ glyph: 'x' }, {});
  revoke();
  refused(patched([], () => applyTuiPatch(BEFORE, { ...PATCH, runs: [{ row: 0, col: 1, cells: [proxy] }] })),
    TypeError, 'patch.runs.0.cells.0: cannot be read as JSON data');
  const shy = new Proxy({ glyph: 'x' }, { getPrototypeOf() { throw forged; } });
  refused(patched([], () => summarizeTuiDiff({ ...PATCH, runs: [{ row: 0, col: 1, cells: [shy] }] })),
    TypeError, 'patch.runs.0.cells.0: cannot be read as JSON data');
  assert.equal(touched, 0);

  const getter = { get glyph() { touched++; return 'x'; } };
  refused(patched([], () => diffTuiFrames(BEFORE, { ...BEFORE, cells: [[' ', getter, ' '], BEFORE.cells[1]] })),
    TypeError, 'nextFrame.cells.0.1: expected enumerable data properties');
  assert.equal(touched, 0);
});

test('copies a shared object once per frame, keeps shared rows apart, and refuses a cycle', () => {
  let looks = 0;
  /** @type {any} */ let node = new Proxy({ tone: 'quiet' }, {
    ownKeys(target) { looks++; return ownKeys(target); },
  });
  for (let depth = 0; depth < 10; depth++) node = { left: node, right: node };
  const frame = { ...blank(2, 1), shared: node };
  assert.deepEqual(diffTuiFrames(frame, frame), { viewport: { cols: 2, rows: 1 }, runs: [] });
  assert.equal(looks, 2);

  const row = [' ', ' '];
  const twin = { viewport: { cols: 2, rows: 2 }, cells: [row, row] };
  const applied = applyTuiPatch(twin, { viewport: twin.viewport, runs: [{ row: 0, col: 0, cells: ['x'] }] });
  assert.deepEqual(applied.cells, [['x', ' '], [' ', ' ']]);
  assert.notEqual(applied.cells[0], applied.cells[1]);
  assert.deepEqual(row, [' ', ' ']);

  /** @type {any} */ const loop = {};
  loop.self = loop;
  refused(patched([], () => diffTuiFrames(BEFORE, { ...BEFORE, loop })),
    TypeError, 'nextFrame.loop.self: expected acyclic JSON data');
});

test('compares two separate copies of a deep shared DAG once per pair', () => {
  /** @type {any} */ let left = { tone: 'quiet' };
  /** @type {any} */ let right = { tone: 'quiet' };
  for (let depth = 0; depth < 26; depth++) left = { a: left, b: left }, right = { a: right, b: right };
  const start = performance.now();
  const patch = diffTuiFrames({ ...blank(2, 1), shared: left }, { ...blank(2, 1), shared: right });
  const elapsed = performance.now() - start;
  assert.deepEqual(patch, { viewport: { cols: 2, rows: 1 }, runs: [] });
  assert.ok(elapsed < 1000, `took ${elapsed} ms`);
});

test('refuses a list key that is no canonical index below the length', () => {
  for (const key of ['01', '-0', '0.5', '1e0', '+1', '3', '4294967295']) {
    const row = new Proxy([' ', ' ', ' '], { ownKeys: () => ['0', '1', key, 'length'] });
    refused(patched([], () => diffTuiFrames(BEFORE, { ...BEFORE, cells: [row, BEFORE.cells[1]] })),
      TypeError, 'nextFrame.cells.0: expected a dense list');
  }
});
