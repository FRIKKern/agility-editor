import assert from 'node:assert/strict';
import test from 'node:test';
import { copyData } from './intent.js';
import { coerceFieldValue } from './field-infer.js';

/** @param {unknown} value */
function copy(value) {
  return copyData(value, 'root', (path, message) => { throw new TypeError(`${path}: ${message}`); });
}

test('128 containers allow a scalar leaf and deeper copies refuse at the first excess container', () => {
  for (const array of [false, true]) {
    /** @type {unknown} */ let value = 1;
    for (let i = 1; i <= 20_000; i++) {
      value = array ? [value] : { a: value };
      if (i === 128) assert.deepEqual(copy(value), value);
    }
    const path = 'root' + (array ? '.0' : '.a').repeat(128);
    assert.throws(() => copy(value), { name: 'TypeError', message: `${path}: expected at most 128 levels of nesting` });
  }
});

test('shared branches spend one budget across a 30-level diamond and each new copy starts fresh', () => {
  let reads = 0;
  // Bound the test itself if the budget disappears.
  /** @type {unknown} */ let value = new Proxy({}, { ownKeys() {
    if (++reads > 65_000) throw new Error('unbounded walk');
    return [];
  } });
  for (let i = 0; i < 30; i++) value = { a: value, b: value };
  assert.throws(() => copy(value), /expected at most 250000 values and keys/);
  assert.ok(reads > 0 && reads < 65_000);
  const shared = { x: 1 }, result = copy([shared, shared]);
  assert.deepEqual(result, [shared, shared]);
  assert.notEqual(result[0], result[1]);
});

test('each dense slot costs a key and a value, plus the array and its length key', () => {
  const list = Array(124_999).fill(null);
  assert.equal(copy(list).length, list.length);
  list.push(null);
  assert.throws(() => copy(list), /expected at most 250000 values and keys/);
});

test('maximum sparse length refuses as a dense-list error without walking holes', () => {
  const blocks = new Array(0xffffffff);
  assert.throws(() => copy({ blocks }), { name: 'TypeError', message: 'root.blocks: expected a dense list' });
  assert.throws(() => coerceFieldValue('portableDoc', { blocks }), { name: 'TypeError', code: 'field-value' });
});
