// inPageOrder promises never to throw: a list that is not one, or a proxy whose traps throw, gives a plain answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inPageOrder, refusedImagesIn } from './refused-image.js';

const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};
const blocks = [{ id: 'a' }, { id: 'b' }];
const a = { blockId: 'a' };
const b = { blockId: 'b' };

test('problems come back in the order of the blocks they name', () => {
  assert.deepEqual(inPageOrder([b, { blockId: 'gone' }, a], blocks), [a, b, { blockId: 'gone' }]);
});

test('problems that are not a readable list give none', () => {
  for (const problems of [null, undefined, 3, 'ab', { blockId: 'a' }, revoked()]) {
    assert.deepEqual(inPageOrder(/** @type {any} */ (problems), blocks), []);
    assert.deepEqual(inPageOrder(/** @type {any} */ (problems), /** @type {any} */ (revoked())), []);
  }
});

test('problems are read as own items, so an iterator that throws is never asked', () => {
  const iterator = new Proxy([b, a], { get(target, key) {
    if (key === Symbol.iterator) throw revoked();
    return Reflect.get(target, key);
  } });
  assert.deepEqual(inPageOrder(/** @type {any} */ (iterator), blocks), [a, b]);
});

test('an unreadable problem or block keeps the problems as they came', () => {
  const hostile = revoked();
  const kept = inPageOrder(/** @type {any} */ ([b, hostile]), blocks);
  assert.equal(kept.length, 2);
  assert.equal(kept[0], b);
  assert.equal(kept[1], hostile);
  for (const pages of [null, 7, revoked(), [revoked(), { id: 'a' }]]) {
    assert.deepEqual(inPageOrder([b, a], /** @type {any} */ (pages)), [b, a]);
  }
});

test('refusedImagesIn gives none for blocks that are not a readable list', () => {
  for (const pages of [null, 7, revoked()]) assert.deepEqual(refusedImagesIn(/** @type {any} */ (pages)), []);
});
