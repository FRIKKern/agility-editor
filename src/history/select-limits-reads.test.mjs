// One reader per call: built-ins taken at load, each key described once, functions refused before any trap, a
// read budget and depth cap past which nothing more is read, and refusals kept so a value met again runs no trap.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copySel, selFor } from './select.js';
import * as readModule from './select-read.js';
import { DEPTH, STEPS, withReader } from './select-read.js';

/** @typedef {import('./select.js').Selection} Selection */

/** Hands a runtime value to the boundary as the declared type, as a hostile caller can.
 * @param {unknown} value @returns {Selection} */
const asSel = (value) => /** @type {Selection} */ (value);
/** @param {unknown} value @returns {{ before: Selection | null, after: Selection | null, text?: boolean }} */
const asEntry = (value) => /** @type {{ before: Selection | null, after: Selection | null }} */ (value);

/** A proxy over `target` that counts each trap by name and key. @param {object} target */
function counted(target) {
  /** @type {Record<string, number>} */ const calls = Object.create(null);
  const bump = (/** @type {string} */ name) => { calls[name] = (calls[name] ?? 0) + 1; };
  const proxy = new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      bump(`describe:${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    ownKeys(t) { bump('ownKeys'); return Reflect.ownKeys(t); },
    get(t, key, r) { bump(`get:${String(key)}`); return Reflect.get(t, key, r); },
    has(t, key) { bump(`has:${String(key)}`); return Reflect.has(t, key); },
    getPrototypeOf(t) { bump('getPrototypeOf'); return Reflect.getPrototypeOf(t); },
    apply(t, self, args) { bump('apply'); return Reflect.apply(/** @type {Function} */ (t), self, args); },
  });
  return { proxy, calls };
}

test('built-ins replaced after load change no read', () => {
  const saved = [
    [Reflect, 'getOwnPropertyDescriptor'], [Reflect, 'ownKeys'], [Reflect, 'defineProperty'], [Object, 'hasOwn'],
    [Array, 'isArray'], [WeakMap.prototype, 'get'], [WeakMap.prototype, 'set'], [Map.prototype, 'get'],
    [Map.prototype, 'has'], [Map.prototype, 'set'], [String.prototype, 'charCodeAt'], [Object, 'create'],
  ].map(([owner, key]) => /** @type {[Record<string, unknown>, string, unknown]} */ (
    [owner, key, /** @type {Record<string, unknown>} */ (owner)[/** @type {string} */ (key)]]));
  const boom = () => { throw new Error('replaced built-in ran'); };
  try {
    for (const [owner, key] of saved) owner[key] = boom;
    assert.deepEqual(copySel({ section: 's', ids: ['a', 'b'] }), { section: 's', ids: ['a', 'b'] });
    const after = { section: 's', ids: ['c'] };
    assert.deepEqual(selFor('redo', { before: null, after }), { section: 's', ids: ['c'] });
  } finally {
    for (const [owner, key, value] of saved) owner[key] = value;
  }
});

test('each key is described once and each key list listed once in a call, a shared value too', () => {
  const ids = counted(['a', 'b']);
  const sel = counted({ text: false, section: 's', ids: ids.proxy });
  Object.defineProperty(sel.proxy, 'before', { value: sel.proxy, enumerable: true, configurable: true });
  for (const key of Object.keys(sel.calls)) delete sel.calls[key];
  assert.deepEqual(selFor('undo', asEntry(sel.proxy)), { section: 's', ids: ['a', 'b'] });
  assert.deepEqual({ ...sel.calls }, { 'describe:text': 1, 'describe:before': 1, 'describe:section': 1,
    'describe:ids': 1 });
  assert.deepEqual({ ...ids.calls }, { 'describe:length': 1, ownKeys: 1, 'describe:0': 1, 'describe:1': 1 });
});

test('a function is refused before any key or trap of it is read', () => {
  const fn = counted(Object.assign(() => {}, { section: 's', ids: ['a'], text: false, before: null }));
  assert.equal(copySel(asSel(fn.proxy)), null);
  assert.equal(selFor('undo', asEntry(fn.proxy)), null);
  for (const key of Object.keys(fn.calls)) delete fn.calls[key];
  assert.equal(copySel(asSel({ section: 's', ids: fn.proxy })), null);
  assert.deepEqual({ ...fn.calls }, {});
});

test('ids keep index order when a proxy lists its keys backwards', () => {
  const ids = new Proxy(['a', 'b', 'c'], { ownKeys: (t) => Reflect.ownKeys(t).reverse() });
  assert.deepEqual(copySel({ section: 's', ids }), { section: 's', ids: ['a', 'b', 'c'] });
});

test('a list past the budget is charged by its keys and refused before any id is described', () => {
  const big = counted(new Array(STEPS + 1).fill('x'));
  assert.equal(copySel({ section: 's', ids: big.proxy }), null);
  assert.equal(big.calls['describe:0'], undefined);
  assert.equal(big.calls.ownKeys, 1);
  const fits = new Array(1000).fill('x');
  assert.equal(copySel({ section: 's', ids: fits })?.ids.length, 1000);
});

test('a refused list or selection met again in the same call is refused with no further trap', () => {
  const keyless = counted({ ids: ['a'] });
  const entry = counted({ text: false, before: keyless.proxy });
  assert.equal(selFor('undo', asEntry(entry.proxy)), null);
  assert.equal(keyless.calls['describe:section'], 1);
  assert.equal(keyless.calls['describe:ids'], undefined);
  const self = { section: 's', ids: /** @type {unknown} */ (null) };
  self.ids = self;
  assert.equal(copySel(asSel(self)), null);
  assert.deepEqual(copySel({ section: 's', ids: ['a'] }), { section: 's', ids: ['a'] }, 'a new call reads afresh');
});

test('a reader inside a trap is its own call, and a throw from a trap never escapes', () => {
  const inner = { section: 'inner', ids: ['i'] };
  /** @type {unknown} */ let nested;
  const outer = new Proxy({ section: 's', ids: ['a'] }, {
    getOwnPropertyDescriptor(t, key) {
      if (key === 'ids') nested = copySel(inner);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  assert.deepEqual(copySel(outer), { section: 's', ids: ['a'] });
  assert.deepEqual(nested, inner);
  const thrower = new Proxy({}, { getOwnPropertyDescriptor() { throw Object.create(null); } });
  assert.equal(copySel(asSel(thrower)), null);
});

test('text is tested by truth alone: no coercion of an object, and an explicit null is no text', () => {
  const boom = () => { throw new Error('coerced'); };
  const sel = { section: 's', ids: ['a'] };
  const loud = { [Symbol.toPrimitive]: boom, valueOf: boom, toString: boom };
  assert.equal(selFor('undo', asEntry({ text: loud, before: sel, after: null })), undefined);
  assert.deepEqual(selFor('undo', asEntry({ text: null, before: sel, after: null })), sel);
  assert.equal(copySel(asSel({ section: null, ids: ['a'] })), null);
  assert.equal(copySel(asSel({ section: 's', ids: null })), null);
});

test('the copy is a fresh dense list whose length is writable, not configurable, and no setter sees an id', () => {
  let ran = 0;
  Object.defineProperty(Array.prototype, 0, { set() { ran++; }, configurable: true });
  try {
    const copy = copySel({ section: 's', ids: ['a', 'b'] });
    assert.equal(ran, 0);
    const length = Object.getOwnPropertyDescriptor(copy?.ids ?? [], 'length');
    assert.deepEqual(length, { value: 2, writable: true, enumerable: false, configurable: false });
  } finally {
    delete Array.prototype[0];
    Array.prototype.length = 0;
  }
  assert.equal(Array.prototype.length, 0);
});

test('a list pays for its length a level down, fresh or met again, so an empty list past DEPTH is refused', () => {
  const at = (/** @type {number} */ depth) => withReader((read) => read.selection({ section: 's', ids: [] }, depth),
    /** @type {unknown} */ ('spent'));
  assert.deepEqual(at(DEPTH - 2), { section: 's', ids: [] });
  assert.equal(at(DEPTH - 1), 'spent', 'an empty list at DEPTH reads its length at DEPTH + 1');
  const shared = /** @type {string[]} */ ([]);
  const twice = (/** @type {number} */ padding) => withReader((read) => {
    const pad = { k: 1 };
    for (let i = 0; i < padding; i++) read.own(pad, 'k', 1);
    read.selection({ section: 'a', ids: shared }, 1);
    return read.selection({ section: 'b', ids: shared }, 1);
  }, /** @type {unknown} */ ('spent'));
  // The first selection costs 7 steps, the second 5, its cached list's length included.
  assert.deepEqual(twice(STEPS - 12), { section: 'b', ids: [] });
  assert.equal(twice(STEPS - 11), 'spent', 'the cached list still pays for its length');
});

test('no value a caller hands in reads as unreadable: the sentinel stays inside the reader', () => {
  assert.equal(Object.hasOwn(readModule, 'UNREADABLE'), false);
  const sel = { section: 's', ids: ['a'] };
  for (const text of [Symbol('unreadable'), Symbol.for('unreadable'), Symbol.iterator]) {
    assert.equal(selFor('undo', asEntry({ text, before: sel, after: null })), undefined, String(text));
  }
  assert.deepEqual(selFor('undo', asEntry({ text: undefined, before: sel, after: null })), sel);
  const read = withReader((r) => r.own({ get x() { return 1; } }, 'x', 1), null);
  assert.equal(Object.getPrototypeOf(read), null);
  assert.deepEqual({ ...read }, { ok: false, value: undefined });
});
