// One reader per call: built-ins taken at load, each entry's name described once, keys charged before any entry is
// described, a read budget and depth cap past which nothing more is read, and answers that match main's.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldGone } from './missing-field.js';
import * as readModule from './missing-field-read.js';
import { STEPS, withReader } from './missing-field-read.js';

/** A proxy over `target` that logs each descriptor read and key listing, and counts any get.
 * @param {object} target @param {string} tag @param {string[]} log @param {boolean} [backwards] */
function watched(target, tag, log, backwards) {
  return new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      log.push(`${tag}:${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    ownKeys(t) {
      log.push(`${tag}:keys`);
      const keys = Reflect.ownKeys(t);
      return backwards ? keys.reverse() : keys;
    },
    get(t, key, r) { log.push(`${tag}:get:${String(key)}`); return Reflect.get(t, key, r); },
  });
}

/** main's fieldGone, kept here so the answers can be compared. @param {unknown} field @param {unknown} fields */
function mainGone(field, fields) {
  if (typeof field !== 'string') return false;
  /** @param {object} record @param {string} key @param {boolean} listed */
  const own = (record, key, listed) => {
    const found = Object.getOwnPropertyDescriptor(record, key);
    return found === undefined || !Object.hasOwn(found, 'value') || (listed && found.enumerable !== true)
      ? undefined : found.value;
  };
  try {
    if (!Array.isArray(fields)) return false;
    const length = own(fields, 'length', false);
    if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0) return false;
    for (let i = 0; i < length; i += 1) {
      const entry = own(fields, `${i}`, true);
      if (entry !== null && typeof entry === 'object' && !Array.isArray(entry) && own(entry, 'name', true) === field) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

test('built-ins replaced after load change no answer', () => {
  const saved = [
    [Reflect, 'getOwnPropertyDescriptor'], [Reflect, 'ownKeys'], [Reflect, 'defineProperty'], [Reflect, 'apply'],
    [Object, 'hasOwn'], [Object, 'create'], [Array, 'isArray'], [WeakMap.prototype, 'get'],
    [WeakMap.prototype, 'set'], [String.prototype, 'charCodeAt'],
  ].map(([owner, key]) => /** @type {[Record<string, unknown>, string, unknown]} */ (
    [owner, key, /** @type {Record<string, unknown>} */ (owner)[/** @type {string} */ (key)]]));
  const boom = () => { throw new Error('replaced built-in ran'); };
  const shared = { name: 'title' };
  try {
    for (const [owner, key] of saved) owner[key] = boom;
    assert.equal(fieldGone('intro', [shared, shared, { name: 'body' }]), true);
    assert.equal(fieldGone('intro', [shared, { name: 'intro' }]), false);
  } finally {
    for (const [owner, key, value] of saved) owner[key] = value;
  }
});

test('getters never run, and polluted prototypes supply no entry and no name', () => {
  let ran = 0;
  const getter = { get name() { ran += 1; return 'intro'; } };
  const list = [getter];
  Object.defineProperty(list, 1, { get() { ran += 1; return { name: 'intro' }; }, enumerable: true });
  assert.equal(fieldGone('intro', list), true);
  assert.equal(ran, 0);
  Object.defineProperty(Object.prototype, 'name', { value: 'intro', configurable: true, writable: true });
  Object.defineProperty(Array.prototype, '0', { value: { name: 'intro' }, configurable: true, writable: true });
  try {
    assert.equal(fieldGone('intro', [, { title: 'x' }]), true);
    assert.equal(fieldGone('intro', [{ title: 'x' }]), true);
  } finally {
    delete (/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Object.prototype))).name;
    delete (/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Array.prototype)))['0'];
  }
});

test('index order holds when a proxy lists its keys backwards, and the first match ends the read', () => {
  /** @type {string[]} */ const log = [];
  const entries = [];
  for (let i = 0; i < 40; i += 1) entries.push(watched({ name: i === 25 ? 'intro' : `f${i}` }, `e${i}`, log));
  assert.equal(fieldGone('intro', watched(entries, 'list', log, true)), false);
  const expected = ['list:length', 'list:keys'];
  for (let i = 0; i <= 25; i += 1) expected.push(`list:${i}`, `e${i}:name`);
  assert.deepEqual(log, expected);
});

test('a failed index read is kept, so a retry of the same list in one call meets no trap again', () => {
  let traps = 0;
  const list = new Proxy([{ name: 'intro' }], {
    getOwnPropertyDescriptor(t, key) {
      if (key === '0') { traps += 1; throw new Error('trap'); }
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  const tries = withReader((read) => {
    for (let i = 0; i < 2; i += 1) {
      try { read.has(list, 'intro', 0); } catch { /* the call's stop, caught by a hostile caller */ }
    }
    return traps;
  }, -1);
  assert.equal(tries, 1);
});

test('a list past the budget is charged by its keys and refused before any entry is described', () => {
  /** @type {string[]} */ const log = [];
  const big = watched(new Array(STEPS).fill(0), 'big', log);
  assert.equal(fieldGone('intro', big), false);
  assert.deepEqual(log, ['big:length', 'big:keys']);
  // A list of n primitives costs 3n + 4 steps: list, length, listing, n + 1 keys, then a slot and a visit each.
  const fits = (STEPS - 4) / 3;
  assert.equal(fieldGone('intro', new Array(Math.floor(fits)).fill(0)), true);
  assert.equal(fieldGone('intro', new Array(Math.floor(fits) + 1).fill(0)), false);
});

test('no sentinel leaves the reader: answers are records with no prototype', () => {
  assert.deepEqual(Object.keys(readModule).sort(), ['DEPTH', 'STEPS', 'withReader']);
  const got = withReader((read) => read.has([{ name: 'intro' }], 'intro', 0), null);
  assert.equal(Object.getPrototypeOf(got), null);
  assert.deepEqual({ ...got }, { ok: true, value: true });
  const refused = withReader((read) => read.has({}, 'intro', 0), null);
  assert.deepEqual({ ...refused }, { ok: false, value: undefined });
});

test('answers match main across a mixed corpus', () => {
  const hidden = Object.defineProperty({}, 'name', { value: 'intro', enumerable: false });
  const corpus = [
    [], [{ name: 'intro' }], [{ name: 'title' }], [null, 7, 'intro', ['intro']], [, { name: 'intro' }],
    [Object.create({ name: 'intro' })], [hidden], [{ name: 'title' }, { name: 'intro' }], [[{ name: 'intro' }]],
    [{ name: undefined }], { length: 1, 0: { name: 'intro' } }, null, undefined, 'intro',
  ];
  for (const fields of corpus) {
    for (const field of ['intro', 'title', '', 7]) {
      assert.equal(fieldGone(field, fields), mainGone(field, fields), `${String(field)} in ${JSON.stringify(fields)}`);
    }
  }
});
