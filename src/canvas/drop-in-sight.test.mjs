// How long the browser's scroll anchoring is off on the canvas. In Chrome: scripts/dev-drop-in-sight.test.mjs.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { letPageStand } from './drop-in-sight.js';

/** @param {boolean} open whether a text is open on the canvas */
function setup(open) {
  /** @type {(() => void)[]} */ let queue = [];
  const defaultView = { requestAnimationFrame: (/** @type {() => void} */ run) => queue.push(run) };
  const canvas = /** @type {any} */ ({ style: {}, ownerDocument: { defaultView },
    querySelectorAll: (/** @type {string} */ of) => open && of === '[data-slot="agility-text"]' ? [{}] : [] });
  return { canvas, frame() { const now = queue; queue = []; for (const run of now) run(); } };
}

test('it is off from the drop until two frames after it has landed', () => {
  const { canvas, frame } = setup(true), landed = letPageStand(canvas), seen = [canvas.style.overflowAnchor];
  for (let i = 0; i < 3; i++) { frame(); seen.push(canvas.style.overflowAnchor); }
  landed();
  for (let i = 0; i < 2; i++) { frame(); seen.push(canvas.style.overflowAnchor); }
  deepEqual(seen, ['none', 'none', 'none', 'none', 'none', '']);
});

test('one drop does not end it for the next', () => {
  const { canvas, frame } = setup(true), first = letPageStand(canvas);
  first();
  frame();
  const second = letPageStand(canvas);
  frame();
  equal(canvas.style.overflowAnchor, 'none', 'the first is over, the second is not');
  second();
  frame();
  frame();
  equal(canvas.style.overflowAnchor, '');
});

test('with no text open it is never touched', () => {
  const { canvas } = setup(false);
  deepEqual([letPageStand(canvas), canvas.style], [undefined, {}]);
});
