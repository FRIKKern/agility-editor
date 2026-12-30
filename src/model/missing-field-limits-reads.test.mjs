// One reader per call: built-ins taken at load, each entry's name described once, keys charged before any entry is
// described, a read budget and depth cap past which nothing more is read, and answers that match main's.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldGone } from './missing-field.js';
import { STEPS } from './missing-field-read.js';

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

test('index order holds when a proxy lists its keys backwards, and the first match ends the read', () => {
  /** @type {string[]} */ const log = [];
  const entries = [];
  for (let i = 0; i < 40; i += 1) entries.push(watched({ name: i === 25 ? 'intro' : `f${i}` }, `e${i}`, log));
  assert.equal(fieldGone('intro', watched(entries, 'list', log, true)), false);
  const expected = ['list:length', 'list:keys'];
  for (let i = 0; i <= 25; i += 1) expected.push(`list:${i}`, `e${i}:name`);
  assert.deepEqual(log, expected);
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
