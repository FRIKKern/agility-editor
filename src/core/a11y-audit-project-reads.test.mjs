// A bound block is shown from the audit's own copy: no Object.prototype accessor, no swapped built-in and no copy cut
// short on a deeper path changes a finding or throws.
import assert from 'node:assert/strict';
import test from 'node:test';
import { auditUniversalA11y } from './a11y-audit.js';

/** @param {unknown} doc */
const codes = (doc) => auditUniversalA11y(doc).issues.map(({ blockId, code }) => `${blockId}:${code}`);

const bound = () => ({
  title: 'Hello', cover: { src: '/bee.png', alt: 'A bee on a flower' }, link: '/next',
  blocks: [
    { id: 'h', type: 'heading', binding: { field: 'title' } },
    { id: 'pic', type: 'image', binding: { field: 'cover' } },
    { id: 'go', type: 'link', text: 'Next', binding: { field: 'link' } },
    { id: 'x', type: 'heading', level: 4, text: 'Deep' },
  ],
});

test('a getter-only key on Object.prototype never meets the projected block', () => {
  const keys = ['heading', 'text', 'src', 'alt', 'href', 'content'];
  /** @type {string[]} */ const reads = [];
  /** @type {unknown} */ let found;
  try {
    for (const key of keys) {
      Object.defineProperty(Object.prototype, key, { configurable: true, get() { reads.push(key); return 'x'; } });
    }
    try {
      found = codes(bound());
    } catch (error) {
      found = error;
    }
  } finally {
    for (const key of keys) Reflect.deleteProperty(Object.prototype, key);
  }
  for (const key of keys) assert.equal(Object.hasOwn(Object.prototype, key), false);
  assert.deepEqual(found, ['x:skipped-heading-level']);
  assert.deepEqual(reads, []);
});

test('swapped built-ins change no finding on bound blocks', () => {
  const expected = codes(bound());
  assert.deepEqual(expected, ['x:skipped-heading-level']);
  const saved = {
    get: Map.prototype.get, has: Map.prototype.has, isArray: Array.isArray, reduce: Array.prototype.reduce,
    push: Array.prototype.push, describe: Object.getOwnPropertyDescriptor, hasOwn: Object.hasOwn,
    keys: Object.keys, ownKeys: Reflect.ownKeys, isInteger: Number.isInteger,
  };
  const boom = () => { throw new Error('swapped built-in ran'); };
  /** @type {unknown} */ let found;
  try {
    Map.prototype.get = boom; Map.prototype.has = boom; Array.prototype.reduce = boom; Array.prototype.push = boom;
    Array.isArray = /** @type {typeof Array.isArray} */ (/** @type {unknown} */ (boom));
    Object.getOwnPropertyDescriptor = boom; Object.hasOwn = boom; Object.keys = boom; Reflect.ownKeys = boom;
    Number.isInteger = boom;
    Array.prototype.length = 4;
    try {
      found = codes(bound());
    } catch (error) {
      found = error;
    }
  } finally {
    Object.assign(Map.prototype, { get: saved.get, has: saved.has });
    Object.assign(Array.prototype, { reduce: saved.reduce, push: saved.push });
    Array.isArray = saved.isArray; Object.getOwnPropertyDescriptor = saved.describe; Object.hasOwn = saved.hasOwn;
    Object.keys = saved.keys; Reflect.ownKeys = saved.ownKeys; Number.isInteger = saved.isInteger;
    Array.prototype.length = 0;
  }
  assert.equal(Array.prototype.length, 0);
  assert.equal(Map.prototype.get, saved.get);
  assert.deepEqual(found, expected);
});

test('a list first cut at depth 63 is read once and whole as root.blocks', () => {
  /** @type {Record<string, number>} */ const seen = {};
  const list = new Proxy([{ id: 'go', type: 'button', text: 'Go' }], {
    getOwnPropertyDescriptor(target, key) {
      seen[String(key)] = (seen[String(key)] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  /** @type {Record<string, unknown>} */ let wrap = { list };
  for (let depth = 62; depth > 1; depth -= 1) wrap = { next: wrap };
  const doc = { deep: wrap, blocks: list };
  assert.deepEqual(codes(doc), []);
  assert.deepEqual(seen, { 0: 1, length: 1 });
  assert.deepEqual(codes({ blocks: list, deep: wrap }), []);
});
