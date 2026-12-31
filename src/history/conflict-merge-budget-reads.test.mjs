import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_DEPTH, MAX_STEPS, jsonReader } from './conflict-merge-read.js';

const refuse = (/** @type {string} */ path, /** @type {string} */ message) => {
  throw new TypeError(`${path}: ${message}`);
};

/** A record with one key whose descriptor trap counts and throws. @param {Record<string, number>} log */
const throwingSlot = (log) => new Proxy({ k: 1 }, {
  getOwnPropertyDescriptor() {
    log.describe = (log.describe ?? 0) + 1;
    throw new Error('descriptor trap ran');
  },
});

/** `inner` under `levels` wrapping records. @param {unknown} inner @param {number} levels */
function nested(inner, levels) {
  let value = inner;
  for (let i = 0; i < levels; i++) value = { a: value };
  return value;
}

test('at the depth limit, a child slot is never described: the copy stops instead', () => {
  /** @type {Record<string, number>} */ const log = {};
  const got = jsonReader(refuse).copy(nested(throwingSlot(log), MAX_DEPTH), 'x');
  assert.equal(got.ok, false);
  assert.equal(log.describe, undefined);
  // One level up, the slot is read, and its trap is refused as unreadable data.
  assert.throws(() => jsonReader(refuse).copy(nested(throwingSlot(log), MAX_DEPTH - 1), 'x'),
    /cannot be read as JSON data/);
  assert.equal(log.describe, 1);
});

test('with the step budget spent, a child slot is never described: the copy stops instead', () => {
  // A list of n zeros, { a: 0 }, then the record costs 2n + 12 steps up to the record's own slot: the list's visit,
  // length step and n + 3 keys; one per zero; four for { a: 0 }; the record's visit, its key and its key sort.
  const filled = (/** @type {number} */ n, /** @type {Record<string, number>} */ log) => {
    const list = new Array(n).fill(0);
    list.push({ a: 0 }, throwingSlot(log));
    return list;
  };
  /** @type {Record<string, number>} */ const spent = {};
  const got = jsonReader(refuse).copy(filled((MAX_STEPS - 12) / 2, spent), 'x');
  assert.equal(got.ok, false);
  assert.equal(spent.describe, undefined);
  /** @type {Record<string, number>} */ const slack = {};
  assert.throws(() => jsonReader(refuse).copy(filled((MAX_STEPS - 12) / 2 - 1, slack), 'x'),
    /cannot be read as JSON data/);
  assert.equal(slack.describe, 1);
});

test('a list stopped on its length step is remembered as failed and never read again', () => {
  /** @type {Record<string, number>} */ const log = {};
  const list = new Proxy([1], {
    ownKeys(target) {
      log.keys = (log.keys ?? 0) + 1;
      return Reflect.ownKeys(target);
    },
  });
  const reader = jsonReader(refuse);
  assert.equal(reader.copy(nested(list, MAX_DEPTH), 'x').ok, false);
  assert.throws(() => reader.copy(list, 'y'), /cannot be read as JSON data/);
  assert.throws(() => reader.copy({ again: list }, 'z'), /cannot be read as JSON data/);
  assert.equal(log.keys, undefined);
  // A new reader is a new call: it reads the list once.
  assert.equal(jsonReader(refuse).copy(list, 'y').ok, true);
  assert.equal(log.keys, 1);
});

test('a list whose list-ness cannot be read is failed before its length step can stop the copy', () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  const reader = jsonReader(refuse);
  assert.equal(reader.copy(nested(proxy, MAX_DEPTH), 'x').ok, false);
  assert.throws(() => reader.copy(proxy, 'y'), /cannot be read as JSON data/);
});
