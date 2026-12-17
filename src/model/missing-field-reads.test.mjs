import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { fieldGone, goneText, goneWords } from './missing-field.js';

const hostile = () => new Proxy([], {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return r.proxy; };

/** Runs `body` with `keys` planted on `proto`, then deletes them and puts back what they replaced.
 * @param {any} proto @param {any} keys @param {() => void} body */
function planted(proto, keys, body) {
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  const names = Reflect.ownKeys(keys), before = [];
  for (let i = 0; i < names.length; i += 1) before[i] = Object.getOwnPropertyDescriptor(proto, names[i]);
  try {
    for (let i = 0; i < names.length; i += 1) Object.defineProperty(proto, names[i],
      { value: keys[names[i]], writable: true, enumerable: false, configurable: true });
    body();
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      delete proto[names[i]];
      if (before[i]) Object.defineProperty(proto, names[i], /** @type {PropertyDescriptor} */ (before[i]));
    }
    Object.defineProperty(Array.prototype, 'length', /** @type {PropertyDescriptor} */ (length));
  }
  equal(Array.prototype.length, 0);
}

test('an inherited, getter or hidden name names no field, and the getter never runs', () => {
  let ran = 0;
  const getter = { get name() { ran += 1; return 'intro'; } };
  const hidden = Object.defineProperty({}, 'name', { value: 'intro', enumerable: false });
  equal(fieldGone('intro', [Object.create({ name: 'intro' })]), true);
  equal(fieldGone('intro', [getter]), true);
  equal(fieldGone('intro', [hidden]), true);
  equal(ran, 0);
  equal(fieldGone('intro', [{ name: 'intro' }]), false);
});

test('Object.prototype supplies no name and a hole is never filled from Array.prototype', () => {
  planted(Object.prototype, { name: 'intro' }, () => {
    equal(fieldGone('intro', [{ title: 'Intro' }]), true);
  });
  planted(Array.prototype, { 0: { name: 'intro' } }, () => {
    equal(fieldGone('intro', [, { name: 'other' }]), true);
    equal(fieldGone('intro', [, { name: 'intro' }]), false);
  });
});

test('replaced Array and String methods change no answer and no words', () => {
  const words = [goneText('intro'), goneWords('intro'), goneWords('intro', 'A heading')];
  planted(Array.prototype, { some: () => true, find: () => undefined, includes: () => true,
    [Symbol.iterator]: function* () { /* empty */ } }, () => {
    planted(String.prototype, { slice: () => 'X', toLowerCase: () => 'X', toUpperCase: () => 'X' }, () => {
      equal(fieldGone('intro', [{ name: 'title' }]), true);
      equal(fieldGone('intro', [{ name: 'title' }, { name: 'intro' }]), false);
      deepEqual([goneText('intro'), goneWords('intro'), goneWords('intro', 'A heading')], words);
    });
  });
  deepEqual(words, ['[“intro”: the document no longer has this field]',
    'This block is filled from “intro”, which the document no longer has.',
    'A heading is filled from “intro”, which the document no longer has.']);
});

test('null, primitive and array entries hold no name and never throw', () => {
  equal(fieldGone('intro', [null, undefined, 7, 'intro', ['intro'], { name: 'intro' }]), false);
  equal(fieldGone('intro', [null, 7, ['intro']]), true);
});

test('a hostile or revoked list, or a hostile entry, lacks nothing and throws nothing', () => {
  equal(fieldGone('intro', hostile()), false);
  equal(fieldGone('intro', revoked()), false);
  const entry = new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('trap'); } });
  equal(fieldGone('intro', [entry]), false);
  equal(fieldGone('intro', [revoked()]), false);
  equal(fieldGone('intro', undefined), false);
});

test('each index and each name is described once and never read through get', () => {
  /** @type {string[]} */ const seen = [];
  /** @type {string[]} */ const got = [];
  const watch = (/** @type {any} */ target, /** @type {string} */ tag) => new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      seen.push(`${tag}:${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    get(t, key, receiver) { got.push(`${tag}:${String(key)}`); return Reflect.get(t, key, receiver); },
  });
  const list = watch([watch({ name: 'title' }, 'a'), watch({ name: 'body' }, 'b')], 'list');
  equal(fieldGone('intro', list), true);
  deepEqual(seen, ['list:length', 'list:0', 'a:name', 'list:1', 'b:name']);
  deepEqual(got, []);
});

test('a symbol or object field never throws: fieldGone is false and the words name nothing', () => {
  const sym = Symbol('intro'), obj = { toString: () => 'planted' };
  equal(fieldGone(/** @type {any} */ (sym), [{ name: 'title' }]), false);
  equal(fieldGone(/** @type {any} */ (obj), [{ name: 'planted' }]), false);
  equal(goneText(sym), '[“”: the document no longer has this field]');
  equal(goneWords(obj, sym), 'This block is filled from “”, which the document no longer has.');
});
