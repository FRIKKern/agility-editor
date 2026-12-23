import assert from 'node:assert/strict';
import { test } from 'node:test';
import { whenIdle } from './when-idle.js';

test('what is saved for an idle moment waits while a block is in the hand', async () => {
  /** @type {(() => void)[]} */ const later = [];
  let held = true, done = 0;
  const view = /** @type {any} */ ({ document: { querySelector: () => held ? {} : null },
    requestIdleCallback: (/** @type {() => void} */ run) => { later.push(run); },
    setTimeout: (/** @type {() => void} */ run) => { later.push(run); } });
  const over = whenIdle(view, () => { done++; });
  for (let i = 0; i < 6; i++) later.shift()?.();
  assert.equal(done, 0);
  held = false;
  for (let i = 0; i < 2; i++) later.shift()?.();
  await over;
  assert.deepEqual([done, later.length], [1, 0]);
});
