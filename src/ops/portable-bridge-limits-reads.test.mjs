import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_VISITS } from './portable-bridge-read.js';
import { fromPortableDoc, toPortableDoc } from './portable-bridge.js';

/** @param {unknown} extra what the document holds at `extra`, met at depth 1 */
const fixture = (extra) => ({ blocks: [{ id: 'a', type: 'paragraph', text: 'Hello' }], extra });
const limited = (error) => error instanceof TypeError && /within the read limits/.test(error.message);
const exports = (extra) => /** @type {unknown[]} */ (toPortableDoc(fixture(extra)).extra);
/** @param {unknown} error */
const pathOf = (error) => /** @type {Record<string, unknown>} */ (error).path;

test('every visit costs a step, and so does every listed key', () => {
  // A list of n items costs n + 1 keys and n + 1 visits.
  const room = Math.floor(MAX_VISITS / 2) - 100;
  for (const item of [0, null, 'x', true]) {
    assert.equal(exports(new Array(room).fill(item)).length, room);
    assert.throws(() => exports(new Array(room + 200).fill(item)), limited, String(item));
  }
});

test('the budget belongs to one call, never the module', () => {
  const part = new Array(Math.floor(MAX_VISITS * 0.4)).fill(0);
  for (let i = 0; i < 3; i++) assert.equal(exports(part).length, part.length);
  const payload = toPortableDoc(fixture(part));
  for (let i = 0; i < 3; i++)
    assert.equal(/** @type {unknown[]} */ (fromPortableDoc(payload).extra).length, part.length);
});

test('a deep, wide or cyclic list at the top is refused, never a hang or a stack overflow', () => {
  let deep = /** @type {unknown} */ ([]);
  for (let i = 0; i < 100000; i++) deep = [deep];
  assert.throws(() => toPortableDoc(deep), limited);
  assert.throws(() => fromPortableDoc(deep), limited);
  assert.throws(() => toPortableDoc(new Array(MAX_VISITS).fill(0)), limited);
  const loop = /** @type {unknown[]} */ ([]);
  loop.push(loop);
  assert.throws(() => fromPortableDoc(loop), (error) => error instanceof TypeError && pathOf(error) === 'portable.0');
  assert.throws(() => toPortableDoc([]), (error) => error instanceof TypeError && pathOf(error) === 'agility');
});
