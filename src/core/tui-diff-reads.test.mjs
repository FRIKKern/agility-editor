import assert from 'node:assert/strict';
import test from 'node:test';
import { applyTuiPatch, diffTuiFrames, summarizeTuiDiff } from './tui-diff.js';

// Built-ins the helpers below restore with, taken before any test replaces one.
const { defineProperty, deleteProperty, getOwnPropertyDescriptor, ownKeys } = Reflect;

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
