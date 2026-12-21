// The terminal projection spends a bounded number of reads on its caller's data: a shared object costs what a fresh
// one would on every path to it, a memoized list's length included, a lying or huge list length stops before its
// items, and each public call has a stop of its own. Every fixture is synthetic.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as tui from './tui-transform.js';
import { MAX_DEPTH, MAX_STEPS } from './tui-transform-read.js';

/** The value, untyped: fixtures here are deliberately not the shapes the types promise. */
function loose(value) {
  return value;
}

// Called untyped, so a fixture may break the shapes the projection's types promise.
const { computeTuiFocusOrder, transformWebToTui, verifyTuiSurfaceIntegrity } = loose(tui);

const section = (extra = {}) => loose({
  type: 'section', id: 'intro',
  blocks: [
    { id: 'title', type: 'heading', heading: 'A field guide', level: 1 },
    { id: 'details', type: 'paragraph', text: 'Bring a coat.' },
  ],
  layout: { mode: 'place', frames: { wide: { cols: 24, ref: true, places: { title: { area: [1, 1, 3, 13] } } } } },
  ...extra,
});

/** A chain of `levels` objects, each holding the next twice: 2^levels paths over levels + 1 objects. */
function sharedChain(levels) {
  const root = loose({});
  let node = root;
  for (let i = 0; i < levels; i++) {
    const next = {};
    node.l = next;
    node.r = next;
    node = next;
  }
  return root;
}

/** `depth` lists, each holding the next. */
function nested(depth) {
  const root = loose([]);
  let node = root;
  for (let i = 0; i < depth; i++) node = node[0] = [];
  return root;
}

/** @param {string} code */
const stops = (code) => (error) => error instanceof RangeError && loose(error).code === code;

test('a shared chain stops with read-steps in a bounded time, and so does the check and the focus order', () => {
  const started = Date.now();
  assert.throws(() => transformWebToTui(section({ extra: sharedChain(40) })), stops('read-steps'));
  const surface = transformWebToTui(section());
  surface.nodes[0].block.extra = sharedChain(40);
  assert.deepEqual(verifyTuiSurfaceIntegrity(surface), [{ code: 'read-steps', path: '',
    message: `terminal input takes more than ${MAX_STEPS} reads` }]);
  const pane = { id: 'a', area: [1, 1, 2, 41], extra: sharedChain(40) };
  assert.throws(() => computeTuiFocusOrder([pane]), stops('read-steps'));
  assert.ok(Date.now() - started < 20000);
});

test('a memoized list is charged on every path: many references to one empty list stop as many fresh ones do', () => {
  const count = Math.ceil(MAX_STEPS / 3);
  const one = [];
  assert.throws(() => transformWebToTui(section({ extra: new Array(count).fill(one) })), stops('read-steps'));
  assert.throws(() => transformWebToTui(section({ extra: Array.from({ length: count }, () => []) })),
    stops('read-steps'));
  // The same count of plain numbers fits: the stop is the lists' own cost, not the count alone.
  assert.equal(transformWebToTui(section({ extra: new Array(count).fill(0) })).source.extra.length, count);
});

test('nesting past MAX_DEPTH stops with read-depth, a shared list one level down included', () => {
  assert.throws(() => transformWebToTui(section({ extra: nested(MAX_DEPTH + 2) })), stops('read-depth'));
  assert.equal(transformWebToTui(section({ extra: nested(MAX_DEPTH - 4) })).nodes.length, 2);
  const empty = [];
  const deep = nested(MAX_DEPTH - 1);
  let leaf = deep;
  while (leaf[0]) leaf = leaf[0];
  leaf[0] = empty;
  assert.throws(() => transformWebToTui(section({ extra: deep, again: empty })), stops('read-depth'));
});

test('a huge sparse list length stops before any item is visited', () => {
  const sparse = [];
  sparse.length = 2 ** 32 - 1;
  const started = Date.now();
  assert.throws(() => transformWebToTui(section({ blocks: sparse })), stops('read-steps'));
  assert.throws(() => computeTuiFocusOrder(sparse), stops('read-steps'));
  const surface = transformWebToTui(section());
  surface.nodes = sparse;
  assert.equal(verifyTuiSurfaceIntegrity(surface)[0].code, 'read-steps');
  assert.ok(Date.now() - started < 5000);
});

test('each public call has its own stop: a stopped call leaves the next one whole', () => {
  assert.throws(() => transformWebToTui(section({ extra: sharedChain(40) })), stops('read-steps'));
  const surface = transformWebToTui(section());
  assert.deepEqual(verifyTuiSurfaceIntegrity(surface), []);
  assert.deepEqual(computeTuiFocusOrder(surface.nodes), ['title', 'details']);
  // A caller's own error is never taken for a stop.
  const thrower = new Proxy({}, { ownKeys() { throw new RangeError('caller'); } });
  assert.deepEqual(transformWebToTui(section(), thrower), surface);
  assert.throws(() => transformWebToTui(thrower), TypeError);
});

/** A `rows` by `cols` table of distinct strings. @param {number} rows @param {number} cols */
const table = (rows, cols) => Array.from({ length: rows },
  (_, r) => Array.from({ length: cols }, (_, c) => `r${r}c${c}`));

/** A section of one paragraph with `extra` own keys. */
const lone = (extra) => loose({ type: 'section', id: 's',
  blocks: [{ id: 'a', type: 'paragraph', text: 'x', ...extra }] });

/** The projection's verdict on `web`: its stop code, or the check's findings as it is and cloned. */
function verdict(web) {
  let surface;
  try {
    surface = transformWebToTui(web);
  } catch (error) {
    if (error instanceof RangeError) return loose(error).code;
    throw error;
  }
  return [verifyTuiSurfaceIntegrity(surface), verifyTuiSurfaceIntegrity(structuredClone(surface))];
}

test('a surface the projection returns never stops the check: a 2469 by 200 table stops the projection instead', () => {
  assert.equal(verdict(lone({ rows: table(2469, 200) })), 'read-steps');
  assert.deepEqual(verdict(lone({ rows: table(2400, 200) })), [[], []]);
});

test('509 nested arrays in a block field stop the projection, as the surface nests them past MAX_DEPTH', () => {
  // nested(n) is n + 1 lists.
  assert.equal(verdict(lone({ deep: nested(508) })), 'read-depth');
  assert.deepEqual(verdict(lone({ deep: nested(504) })), [[], []]);
});

test('the check reads the surface and checks it under a budget each, never pooled', () => {
  const surface = transformWebToTui(lone({ rows: table(2400, 200) }));
  assert.deepEqual(verifyTuiSurfaceIntegrity(surface), []);
  surface.nodes[0].block.rows = table(2600, 200);
  assert.equal(verifyTuiSurfaceIntegrity(surface)[0].code, 'read-steps');
});
