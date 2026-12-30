// Slot mapping's reads are bounded per call: every key listed and every value copied counts against MAX_STEPS, a
// shared object once per path to it, and a copy stops past MAX_DEPTH. A stop is one refusal, never a hang or a stack
// overflow, and it is this call's alone; options are read without destructuring, and defaults are fresh each call.
import assert from 'node:assert/strict';
import test from 'node:test';
import { OpRefused } from './place.js';
import { MAX_DEPTH, MAX_STEPS } from './slot-map-read.js';
import { mapBlockSlots } from './slot-map.js';

/** @param {unknown} block @param {string} [surface] @param {unknown} [options] */
const map = (block, surface = 'web', options = undefined) => mapBlockSlots(block,
  /** @type {never} */ (surface), /** @type {never} */ (options));
/** @param {() => unknown} fn */
function refusal(fn) {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof OpRefused);
    return [error.code, error.findings[0].path, error.message];
  }
  return assert.fail('no refusal');
}
const STEPS = ['read-steps', 'input', `The input takes more than ${MAX_STEPS} reads`];
const DEPTH = ['read-depth', 'input', `The input nests deeper than ${MAX_DEPTH} levels`];
/** @param {Record<string, unknown>} slots */
const block = (slots) => ({ id: 'story', type: 'hero', slots });
/** A list `levels` deep where every level holds the next one twice. @param {number} levels */
function doubling(levels) {
  /** @type {unknown} */ let node = 'Hi';
  for (let i = 0; i < levels; i += 1) node = [node, node];
  return node;
}

test('a fair block at the limits keeps its mapping', () => {
  assert.equal(map(block({ body: doubling(8) })).slots.body?.text, 'Hi'.repeat(256));
});

test('shared values cost one visit per path, so a doubling list stops at the step cap', () => {
  assert.deepEqual(refusal(() => map(block({ body: doubling(20) }))), STEPS);
  assert.deepEqual(refusal(() => map(block({ title: 'T' }), 'web', { doc: { shared: doubling(20) } })), STEPS);
});

test('nesting past the depth cap stops the call, in the block, its items and the doc', () => {
  /** @type {unknown} */ let body = 'Deep';
  for (let i = 0; i < MAX_DEPTH + 2; i += 1) body = [body];
  assert.deepEqual(refusal(() => map(block({ body }))), DEPTH);
  /** @type {Record<string, unknown>} */ let item = { title: 'Leaf' };
  for (let i = 0; i < MAX_DEPTH; i += 1) item = { title: `L${i}`, items: [item] };
  assert.deepEqual(refusal(() => map(block({ items: [item] }))), DEPTH);
  /** @type {unknown} */ let deep = 'x';
  for (let i = 0; i < MAX_DEPTH + 2; i += 1) deep = { deep };
  assert.deepEqual(refusal(() => map(block({ title: 'T' }), 'web', { doc: { deep } })), DEPTH);
});

test('top-level lists, callables and primitives are refused as data, and list or null options are none', () => {
  /** @type {unknown[]} */ const cyclic = [];
  cyclic.push(cyclic);
  assert.deepEqual(refusal(() => map(cyclic)), ['slot-data', 'block.0', 'expected acyclic JSON data']);
  assert.deepEqual(refusal(() => map([block({ title: 'T' })])), ['slot-shape', 'block', 'Expected record']);
  assert.deepEqual(refusal(() => map(() => block({}))), ['slot-data', 'block', 'expected acyclic JSON data']);
  assert.deepEqual(refusal(() => map(undefined)), ['slot-data', 'block', 'expected acyclic JSON data']);
  const fair = map(block({ title: 'T' }), 'tui');
  // A list, null or primitive as options means the defaults; an inherited key is never an option.
  const inherited = Object.create({ cols: 1 });
  const listed = [[], [{ cols: 1 }], Object.assign([], { cols: 1 }), Object.assign([], { cols: 0 })];
  for (const options of [...listed, null, 'tui', 7, inherited]) {
    assert.deepEqual(map(block({ title: 'T' }), 'tui', options), fair);
  }
});

test('a stop is this call\'s alone, and each call gets fresh results', () => {
  assert.deepEqual(refusal(() => map(block({ body: doubling(20) }))), STEPS);
  const first = map(block({ title: 'T', body: 'B' })), second = map(block({ title: 'T', body: 'B' }));
  assert.deepEqual(first, second);
  assert.notEqual(first.slots, second.slots);
  assert.notEqual(first.fieldRefs, second.fieldRefs);
});
