// A selection is read as own data: no prototype supplies its section or an id, no getter or proxy trap runs or
// throws past the reader, and a list must be a dense list of strings. Anything else is nothing selected.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copySel, selFor } from './select.js';
import { createStack, HistoryError } from './stack.js';

/** Runs `read` with `values` planted on `proto`, then removes them, restoring Array.prototype.length too.
 * @template T @param {object} proto @param {Record<PropertyKey, unknown>} values @param {() => T} read @returns {T} */
function polluted(proto, values, read) {
  // Index loops only: a planted Array.prototype iterator must not run the setup or the cleanup.
  const keys = Reflect.ownKeys(values);
  const saved = keys.map((key) => Object.getOwnPropertyDescriptor(proto, key));
  const length = Array.prototype.length;
  try {
    for (let i = 0; i < keys.length; i++) {
      Object.defineProperty(proto, keys[i], { value: values[keys[i]], writable: true, configurable: true });
    }
    return read();
  } finally {
    for (let i = 0; i < keys.length; i++) {
      const entry = saved[i];
      if (entry) Object.defineProperty(proto, keys[i], entry);
      else delete proto[/** @type {any} */ (keys[i])];
    }
    Array.prototype.length = length;
  }
}

test('Object.prototype never supplies a section, ids or a text flag', () => {
  const sel = { section: 's1', ids: ['a'] };
  const none = /** @type {any} */ ({});
  assert.equal(polluted(Object.prototype, { section: 'evil' }, () => copySel({ ...none, ids: ['a'] })), null);
  assert.equal(polluted(Object.prototype, { ids: ['evil'] }, () => copySel({ ...none, section: 's1' })), null);
  assert.deepEqual(polluted(Object.prototype, { text: true }, () => selFor('undo', { before: sel, after: null })), sel);
  assert.equal(polluted(Object.prototype, { before: sel }, () => selFor('undo', { ...none, after: null })), null);
  const stack = createStack();
  assert.throws(
    () => polluted(Object.prototype, { section: 'evil', ids: ['x'] }, () => stack.select(/** @type {any} */ ({}))),
    HistoryError,
  );
  stack.begin('Moved');
  stack.record({ op: 'noop' });
  assert.equal(stack.commit()?.after, null);
});

test('select(null) clears the held selection', () => {
  const stack = createStack();
  const sel = { section: 's1', ids: ['a'] };
  stack.select(sel);
  stack.begin('Moved');
  stack.record({ op: 'noop' });
  stack.select(null);
  const step = stack.commit();
  assert.deepEqual(step?.before, sel);
  assert.equal(step?.after, null);
});

test('Array.prototype never fills a hole, and its iterator never runs', () => {
  const holey = ['a', , 'c'];
  assert.equal(polluted(Array.prototype, { 1: 'evil' }, () => copySel({ section: 's', ids: holey })), null);
  let ran = 0;
  const iterator = function* () { ran++; yield 'evil'; };
  const copy = polluted(Array.prototype, { [Symbol.iterator]: iterator }, () => copySel({ section: 's', ids: ['a'] }));
  assert.deepEqual(copy, { section: 's', ids: ['a'] });
  assert.equal(ran, 0);
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.hasOwn(Array.prototype, 1), false);
});

test('a string, a non-string id, a stray index-like key or a huge sparse list is no selection', () => {
  assert.equal(copySel(/** @type {any} */ ({ section: 's', ids: 'ab' })), null);
  assert.equal(copySel(/** @type {any} */ ({ section: 's', ids: [1] })), null);
  assert.equal(copySel(/** @type {any} */ ({ section: 1, ids: ['a'] })), null);
  for (const key of ['-1', '1.5', '4294967295']) {
    const ids = ['a'];
    Object.defineProperty(ids, key, { value: 'evil', enumerable: true });
    assert.equal(copySel({ section: 's', ids }), null, key);
  }
  const sparse = ['a'];
  sparse.length = 4294967295;
  assert.equal(copySel({ section: 's', ids: sparse }), null);
  assert.deepEqual(copySel(Object.assign(Object.create(null), { section: 's', ids: ['a', 'b'] })),
    { section: 's', ids: ['a', 'b'] });
});

test('no getter runs and no trap throws past the reader', () => {
  let calls = 0;
  const getter = { section: 's', get ids() { calls++; return ['a']; } };
  assert.equal(copySel(getter), null);
  assert.equal(calls, 0);
  const boom = () => { throw new Error('trap'); };
  const coerce = { [Symbol.toPrimitive]: boom };
  const spoofed = new Proxy(['a'], { get: (target, key) => key === 'length' ? coerce : Reflect.get(target, key) });
  assert.deepEqual(copySel({ section: 's', ids: spoofed }), { section: 's', ids: ['a'] });
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  for (const sel of [new Proxy({ section: 's', ids: ['a'] }, { getOwnPropertyDescriptor: boom }),
    { section: 's', ids: new Proxy(['a'], { ownKeys: boom }) }, proxy, { section: 's', ids: proxy }]) {
    assert.equal(copySel(/** @type {any} */ (sel)), null);
  }
  assert.equal(selFor('redo', /** @type {any} */ (proxy)), null);
  assert.deepEqual(copySel(new Proxy({ section: 's', ids: ['a'] }, { get: boom })), { section: 's', ids: ['a'] });
});

test('the own keys of ids must be length and each index below it, not just as many keys', () => {
  const spoofed = new Proxy(['a'], { ownKeys: () => ['length', '4294967295'] });
  assert.equal(copySel({ section: 's', ids: spoofed }), null);
  for (const keys of [['length', '1'], ['length', '00'], ['length', '-0'], ['0', '0']]) {
    assert.equal(copySel({ section: 's', ids: new Proxy(['a'], { ownKeys: () => keys }) }), null, String(keys));
  }
  assert.deepEqual(copySel({ section: 's', ids: new Proxy(['a', 'b'], {}) }), { section: 's', ids: ['a', 'b'] });
});

test('a throwing trap or an accessor on text, before or after is no selection, never a missing key', () => {
  const sel = { section: 's', ids: ['a'] };
  const throwsOn = (/** @type {string} */ name) => new Proxy({ text: false, before: sel, after: sel }, {
    getOwnPropertyDescriptor(target, key) {
      if (key === name) throw new Error('trap');
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  assert.equal(selFor('undo', /** @type {any} */ (throwsOn('text'))), null);
  assert.equal(selFor('redo', /** @type {any} */ (throwsOn('after'))), null);
  assert.deepEqual(selFor('undo', /** @type {any} */ (throwsOn('after'))), sel);
  let calls = 0;
  const getter = { before: sel, after: null, get text() { calls++; return false; } };
  assert.equal(selFor('undo', getter), null);
  assert.equal(calls, 0);
  assert.equal(selFor('undo', { before: sel, after: null }) !== null, true);
  for (const name of ['section', 'ids']) {
    const proxy = new Proxy(sel, { getOwnPropertyDescriptor(target, key) {
      if (key === name) throw new Error('trap');
      return Reflect.getOwnPropertyDescriptor(target, key);
    } });
    assert.equal(copySel(proxy), null, name);
  }
});
