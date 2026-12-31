// intent.js reads with the built-ins taken at load: a page that later replaces a Reflect, Object, Array, Number,
// String, RegExp or Set member, Set itself, or an iterator changes nothing read, and none of them runs. A setter
// planted on Array.prototype, Object.prototype or Error.prototype never takes a finding, a field or an error's
// findings. Every plant is put back in a finally before anything asserts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { copyData, IntentError, isDataRecord, normalizeIntent, validateIntent } from './intent.js';

// Taken before any test plants anything, so putting things back never goes through what a test planted.
const define = Reflect.defineProperty, describe = Reflect.getOwnPropertyDescriptor, remove = Reflect.deleteProperty;

/** A descriptor with no prototype, so a planted Object.prototype.get or set cannot spoil it. @param {object} fields
 * @returns {PropertyDescriptor} */
const slot = (fields) => /** @type {PropertyDescriptor} */ ({ __proto__: null, ...fields });

/** Runs `read` with each [target, key, descriptor] planted, then puts every one back whatever happens.
 * @template T @param {[object, PropertyKey, PropertyDescriptor][]} plants @param {() => T} read @returns {T} */
function planted(plants, read) {
  /** @type {(PropertyDescriptor | undefined)[]} */ const saved = [];
  for (let i = 0; i < plants.length; i++) saved[i] = describe(plants[i][0], plants[i][1]);
  try {
    for (let i = 0; i < plants.length; i++) {
      define(plants[i][0], plants[i][1], slot({ configurable: true, ...plants[i][2] }));
    }
    return read();
  } finally {
    for (let i = plants.length - 1; i >= 0; i--) {
      const target = plants[i][0], key = plants[i][1], had = saved[i];
      remove(target, key);
      if (had) define(target, key, slot(had));
    }
  }
}

/** A replacement that counts its calls and throws. @param {object} target @param {PropertyKey} key
 * @param {{ calls: number }} seen @returns {[object, PropertyKey, PropertyDescriptor]} */
const spy = (target, key, seen) => [target, key, slot({ writable: true, value: function () {
  seen.calls++;
  throw new Error(`${String(key)} ran`);
} })];
/** A replacement that counts its calls and lies with `lure`. @param {object} target @param {PropertyKey} key
 * @param {{ calls: number }} seen @param {unknown} lure @returns {[object, PropertyKey, PropertyDescriptor]} */
const liar = (target, key, seen, lure) => [target, key, slot({ writable: true, value: () => {
  seen.calls++;
  return lure;
} })];
/** An accessor that counts every get or set. @param {object} target @param {PropertyKey} key
 * @param {{ calls: number }} seen @returns {[object, PropertyKey, PropertyDescriptor]} */
const trap = (target, key, seen) => [target, key, slot({ get: () => { seen.calls++; return 'lure'; },
  set: () => { seen.calls++; } })];

const intent = () => ({ role: 'intro', priority: 2, readingGroup: 'Story', keepTogether: true,
  boundFieldRefs: ['story.title', 'asset.cover'], emphasis: 'strong', fallbackKind: 'alt-text' });
const broken = () => ({ zeta: 1, alpha: 2, priority: -1, role: 'Two words', readingGroup: ' x ',
  boundFieldRefs: ['story.title', 'story.title', 'data..x'] });
const data = () => ({ b: [1, 'two', { c: null }], a: { z: true, y: [] } });
/** @param {() => unknown} run */
const caught = (run) => {
  try {
    return { kept: run() };
  } catch (error) {
    return error instanceof IntentError ? { name: error.name, findings: error.findings } : { other: true };
  }
};
const READS = [() => validateIntent(intent()), () => validateIntent(broken()), () => validateIntent([]),
  () => caught(() => normalizeIntent(intent(), ['asset.cover', 'asset.cover'])),
  () => caught(() => normalizeIntent(intent(), ['story.body', 'asset.alt'])),
  () => caught(() => normalizeIntent(broken())), () => caught(() => normalizeIntent(intent(), ['x', 'x..y'])),
  () => copyData(data(), 'data', () => { throw new Error('refused'); }), () => isDataRecord(data())];
/** Every read once, on fresh values, with an index loop only; a throw is kept as the result. */
function readAll() {
  /** @type {unknown[]} */ const out = [];
  for (let i = 0; i < READS.length; i++) {
    let got;
    try { got = READS[i](); } catch { got = { threw: true }; }
    define(out, i, slot({ value: got, writable: true, enumerable: true, configurable: true }));
  }
  return out;
}

const SORTED = ['asset.cover', 'story.title'];
const required = { code: 'intent-ref-required', path: 'requiredFieldRefs',
  message: 'required field references are a list of safe field paths' };
const CLEAN = [[], [
  { code: 'intent-key', path: 'intent.alpha', message: 'unrecognized author-intent field' },
  { code: 'intent-key', path: 'intent.zeta', message: 'unrecognized author-intent field' },
  { code: 'intent-value', path: 'intent.priority', message: 'priority is a nonnegative safe integer' },
  { code: 'intent-value', path: 'intent.readingGroup',
    message: 'readingGroup is a nonempty string without surrounding whitespace' },
  { code: 'intent-ref-duplicate', path: 'intent.boundFieldRefs[1]', message: 'a field path may occur only once' },
  { code: 'intent-ref', path: 'intent.boundFieldRefs[2]', message: 'each reference is a safe field path' },
  { code: 'intent-value', path: 'intent.role', message: 'role is a lowercase token' },
], [{ code: 'intent-shape', path: 'intent', message: 'intent is a plain data record' }],
{ kept: { priority: 2, readingGroup: 'Story', keepTogether: true, fallbackKind: 'alt-text', boundFieldRefs: SORTED,
  role: 'intro', emphasis: 'strong' } },
{ name: 'IntentError', findings: [
  { code: 'intent-ref-missing', path: 'intent.boundFieldRefs', message: 'missing required field reference asset.alt' },
  { code: 'intent-ref-missing', path: 'intent.boundFieldRefs', message: 'missing required field reference story.body' },
] },
{ name: 'IntentError', findings: [
  { code: 'intent-key', path: 'intent.alpha', message: 'unrecognized author-intent field' },
  { code: 'intent-key', path: 'intent.zeta', message: 'unrecognized author-intent field' },
  { code: 'intent-value', path: 'intent.priority', message: 'priority is a nonnegative safe integer' },
  { code: 'intent-value', path: 'intent.readingGroup',
    message: 'readingGroup is a nonempty string without surrounding whitespace' },
  { code: 'intent-ref-duplicate', path: 'intent.boundFieldRefs[1]', message: 'a field path may occur only once' },
  { code: 'intent-ref', path: 'intent.boundFieldRefs[2]', message: 'each reference is a safe field path' },
  { code: 'intent-value', path: 'intent.role', message: 'role is a lowercase token' },
] }, { name: 'IntentError', findings: [required] },
{ a: { y: [], z: true }, b: [1, 'two', { c: null }] }, true];

test('an untouched page reads as it always has', () => {
  assert.deepEqual(readAll(), CLEAN);
});

test('a page that replaces built-ins after load runs none of them and changes nothing read', () => {
  const seen = { calls: 0 };
  const got = planted([
    spy(Reflect, 'apply', seen), spy(Reflect, 'construct', seen), spy(Reflect, 'defineProperty', seen),
    spy(Reflect, 'ownKeys', seen), spy(Reflect, 'getOwnPropertyDescriptor', seen),
    spy(Reflect, 'getPrototypeOf', seen), spy(Object, 'getPrototypeOf', seen), spy(Object, 'hasOwn', seen),
    spy(Object, 'create', seen), spy(Object, 'fromEntries', seen), spy(Object, 'getOwnPropertyDescriptor', seen),
    spy(Array, 'isArray', seen), spy(Array, 'from', seen), spy(Number, 'isSafeInteger', seen),
    spy(Number, 'isFinite', seen), spy(globalThis, 'Set', seen), spy(globalThis, 'String', seen),
    spy(globalThis, 'TypeError', seen), spy(Set.prototype, 'has', seen), spy(Set.prototype, 'add', seen),
    spy(Set.prototype, 'delete', seen), spy(Set.prototype, Symbol.iterator, seen),
    spy(String.prototype, 'trim', seen), spy(RegExp.prototype, 'exec', seen), spy(RegExp.prototype, 'test', seen),
    spy(Array.prototype, 'map', seen), spy(Array.prototype, 'some', seen), spy(Array.prototype, 'sort', seen),
    spy(Array.prototype, 'every', seen), spy(Array.prototype, 'filter', seen), spy(Array.prototype, 'push', seen),
    spy(Array.prototype, 'includes', seen), spy(Array.prototype, Symbol.iterator, seen),
  ], readAll);
  assert.equal(seen.calls, 0);
  assert.deepEqual(got, CLEAN);
});

test('built-ins replaced with liars after load are never asked', () => {
  const seen = { calls: 0 };
  const got = planted([
    liar(Array, 'isArray', seen, false), liar(Object, 'getPrototypeOf', seen, Object.prototype),
    liar(Reflect, 'ownKeys', seen, []), liar(Number, 'isSafeInteger', seen, true), liar(Set.prototype, 'has', seen,
      false), liar(String.prototype, 'trim', seen, 'Story'), liar(RegExp.prototype, 'test', seen, true),
    liar(Array.prototype, 'sort', seen, []), liar(Array.prototype, 'includes', seen, true),
  ], readAll);
  assert.equal(seen.calls, 0);
  assert.deepEqual(got, CLEAN);
});

test('a setter planted on a prototype never takes a finding, a field or an error\'s findings', () => {
  const seen = { calls: 0 };
  const got = planted([trap(Array.prototype, '0', seen), trap(Array.prototype, '1', seen),
    trap(Object.prototype, 'priority', seen), trap(Object.prototype, 'role', seen),
    trap(Object.prototype, 'findings', seen), trap(Object.prototype, 'a', seen)], readAll);
  assert.equal(seen.calls, 0);
  assert.deepEqual(got, CLEAN);
});
