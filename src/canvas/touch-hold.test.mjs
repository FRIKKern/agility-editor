// Who has a finger on a block, the page or the block (touch-hold.js), without a browser. That a swipe scrolls is seen
// in scripts/dev-swipe-scrolls.test.mjs, and that it takes nothing in the hand in pointer.test.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOLD, holdPage, restOf } from './touch-hold.js';

/** A press on something that is `on`, at 1000 ms. @param {string} pointerType @param {string} [on] */
const down = (pointerType, on = '') => /** @type {any} */ ({ pointerType, timeStamp: 1000,
  target: { closest: (/** @type {string} */ selector) => on && selector.includes(on) ? {} : null } });
const at = (/** @type {number} */ timeStamp) => /** @type {any} */ ({ timeStamp });

test('a finger has the block once it has rested, a mouse and a pen at once', () => {
  const finger = restOf(down('touch'));
  assert.deepEqual([1000, 1000 + HOLD - 1, 1000 + HOLD, 5000].map((ms) => finger(at(ms))), [false, false, true, true]);
  for (const hand of ['mouse', 'pen']) assert.equal(restOf(down(hand))(at(1000)), true, hand);
});

test('a finger on a size handle, or on the block’s own handle, has it at once', () => {
  for (const on of ['[data-resize]', '[data-grip]']) assert.equal(restOf(down('touch', on))(at(1000)), true, on);
});

test('the page is kept still only under a finger that has the block', () => {
  /** @type {Parameters<typeof holdPage>[1]} */ let press = () => null;
  /** @type {any} */ let hear;
  /** @type {any} */ let how;
  const block = {};
  const canvas = {
    contains: (node) => node === block,
    addEventListener(type, run, options) {
      if (type === 'touchmove') [hear, how] = [run, options];
    },
  };
  holdPage(/** @type {any} */ (canvas), () => press(), () => { press = () => null; });
  assert.equal(how.passive, false, 'or the browser takes no no');
  const kept = (/** @type {number} */ timeStamp, cancelable = true, fingers = 1) => {
    let no = false;
    const touches = Array.from({ length: fingers }, () => ({ target: block }));
    hear({ timeStamp, cancelable, touches, preventDefault() { no = true; } });
    return no;
  };
  assert.equal(kept(5000), false, 'nothing is pressed, or a swipe was let go');
  const at = down('touch'), rests = restOf(at);
  press = () => ({ at, state: {}, rests });
  assert.deepEqual([kept(1050), kept(1150), kept(1150, false)], [false, true, false]);
  assert.equal(kept(1150, true, 2), false, 'a pinch belongs to the page even after the hold');
  assert.equal(kept(1200), false, 'lifting one finger does not resume the carry');
  press = () => ({ at, state: null, rests });
  assert.equal(kept(1150), false, 'a block that can’t be moved');
  for (const type of ['pen', 'mouse']) {
    const hand = down(type);
    press = () => ({ at: hand, state: {}, rests: restOf(hand) });
    assert.equal(kept(1010, true, 2), true, type);
  }
});
