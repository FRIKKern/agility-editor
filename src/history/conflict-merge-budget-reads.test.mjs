import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_DEPTH, jsonReader } from './conflict-merge-read.js';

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
