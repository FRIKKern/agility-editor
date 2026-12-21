import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitizeMailMarkup } from './mail-sanitize.js';
import { MAX_DEPTH, MAX_VISITS, sanitizeReader } from './mail-sanitize-read.js';

const clean = /** @type {(input: unknown, options?: unknown) => { html: string, ok: boolean }} */ (sanitizeMailMarkup);
const HTML = '<a href="https://example.invalid/x">Read</a><p>Lead</p>';
const PLAIN = clean(HTML);
const REFUSED = { html: '', removed: 0, ok: false, findings: [
  { code: 'mail-options', path: 'options', message: 'Expected options as plain readable data' }] };
/** A fresh reader's verdict on `value`: true when it can be read. @param {unknown} value */
const readable = (value) => {
  const reader = sanitizeReader();
  return reader.read(value) !== reader.unread;
};

/** `leaf` wrapped in `levels` records, as `{ a: { a: … leaf } }`. @param {unknown} leaf @param {number} levels */
function nested(leaf, levels) {
  let value = leaf;
  for (let i = 0; i < levels; i++) value = { a: value };
  return value;
}

test('a read stops past MAX_DEPTH levels, a primitive or an empty leaf counted as a level', () => {
  // The options record is level 0, so a leaf under MAX_DEPTH - 1 more records sits at MAX_DEPTH.
  assert.deepEqual(clean(HTML, { deep: nested(1, MAX_DEPTH - 1) }), PLAIN);
  assert.deepEqual(clean(HTML, { deep: nested(1, MAX_DEPTH) }), REFUSED);
  assert.deepEqual(clean(HTML, { deep: nested(undefined, MAX_DEPTH) }), REFUSED);
  assert.deepEqual(clean(HTML, { deep: nested(null, MAX_DEPTH) }), REFUSED);
  assert.deepEqual(clean(HTML, { deep: nested({}, MAX_DEPTH - 1) }), PLAIN);
  assert.deepEqual(clean(HTML, { deep: nested({}, MAX_DEPTH) }), REFUSED);
  assert.deepEqual(clean(HTML, { deep: nested([], MAX_DEPTH - 1) }), PLAIN);
  assert.deepEqual(clean(HTML, { deep: nested([], MAX_DEPTH) }), REFUSED);
  assert.equal(readable(nested(1, MAX_DEPTH)), true);
  assert.equal(readable(nested(1, MAX_DEPTH + 1)), false);
});

test('a copy reused deeper keeps its height, and a reused leaf has none', () => {
  const tall = nested(1, 10);
  assert.deepEqual(clean(HTML, { a: tall, b: nested(tall, MAX_DEPTH - 10) }), REFUSED);
  assert.deepEqual(clean(HTML, { a: tall, b: nested(tall, MAX_DEPTH - 12) }), PLAIN);
  const leaf = {}, list = [];
  assert.deepEqual(clean(HTML, { a: leaf, b: list, c: nested(leaf, MAX_DEPTH - 1), d: nested(list, MAX_DEPTH - 1) }),
    PLAIN);
});

test('every visit is charged: primitives, nullish and explicit undefined alike', () => {
  // A list of n items costs one visit, n + 1 keys and n item visits: 2n + 2.
  const n = MAX_VISITS / 2 - 1;
  for (const item of [undefined, null, 0, 'x', true]) {
    assert.equal(readable(new Array(n).fill(item)), true, `${String(item)} at the budget`);
    assert.equal(readable(new Array(n + 1).fill(item)), false, `${String(item)} past the budget`);
  }
  assert.deepEqual(clean(HTML, { allowedLinkOrigins: new Array(n).fill(undefined) }), REFUSED);
});

test('memo hits are charged, so a shared object listed many times still meets the budget', () => {
  // Fresh work is the list's n + 1 keys, one visit for it and one for the shared object: well under the budget.
  // The n - 1 memo hits alone push the call past it.
  const n = MAX_VISITS / 2 + 16, shared = {};
  assert.ok(n + 3 < MAX_VISITS * 0.6);
  assert.equal(readable(new Array(n).fill(shared)), false);
  assert.equal(readable(new Array(MAX_VISITS / 2 - 1).fill(shared)), true);
  assert.deepEqual(clean(HTML, { many: new Array(n).fill(shared) }), REFUSED);
});

test('keys are charged before any descriptor is read', () => {
  let described = 0;
  const keys = [];
  for (let i = 0; i <= MAX_VISITS; i++) keys.push(`k${i}`);
  const wide = new Proxy({}, {
    ownKeys: () => keys,
    getOwnPropertyDescriptor: () => { described++; return undefined; },
  });
  assert.deepEqual(clean(HTML, { wide }), REFUSED);
  assert.equal(described, 0);
});

test('the budget is each call\'s own, never shared across calls or readers', () => {
  const heavy = new Array(MAX_VISITS / 2 - 8).fill(0);
  for (let i = 0; i < 4; i++) assert.deepEqual(clean(HTML, { heavy }), PLAIN);
  const one = sanitizeReader(), two = sanitizeReader();
  assert.notEqual(one.read(new Array(MAX_VISITS / 2 - 1).fill(0)), one.unread);
  assert.notEqual(two.read(new Array(MAX_VISITS / 2 - 1).fill(0)), two.unread);
  assert.notEqual(one.unread, two.unread);
});

test('a cycle is unreadable, never a hang', () => {
  /** @type {Record<string, unknown>} */ const loop = { allowedLinkOrigins: ['https://example.invalid'] };
  loop.self = loop;
  assert.deepEqual(clean(HTML, loop), REFUSED);
  const list = [];
  list[0] = list;
  assert.deepEqual(clean(HTML, { allowedLinkOrigins: list }), REFUSED);
});
