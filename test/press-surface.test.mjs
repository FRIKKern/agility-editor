// The press that switches surface in the browser tests reaches the control, or is sent again. Chrome can route a
// press by the layout it drew before a scroll, so the first one may land beside it. A control that is hidden, or has
// something over it, is never pressed, whichever helper presses. A fake page and tab, no browser.
import { deepEqual, equal, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import { pointerClick, pressSurface } from '../test-support/mail-frame.mjs';

/** A tab whose first `misses` presses land beside the control. `seen` and `clear` say, for each look at the page,
 * whether the control is visible and whether nothing is over it.
 * @param {number} misses @param {{ seen?: () => boolean, clear?: () => boolean }} [page] */
function tabThatMisses(misses, { seen = () => true, clear = () => true } = {}) {
  let presses = 0;
  const state = { value: 'web', get presses() { return presses; } };
  const heard = [];
  const item = {
    dataset: {}, scrollIntoView() {}, getBoundingClientRect: () => ({ x: 10, y: 20, width: 40, height: 20 }),
    addEventListener: (type, run) => { equal(type, 'pointerdown'); heard.push(run); },
    checkVisibility: seen, closest: () => null, contains: (node) => node === item,
  };
  const document = { querySelector: (selector) => {
    equal(selector, '[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]');
    return item;
  }, elementFromPoint: (x, y) => { deepEqual([x, y], [30, 30]); return clear() ? item : {}; } };
  const requestAnimationFrame = (run) => setImmediate(run);
  return { state, tab: {
    evaluate: async (expression) => new Function('document', 'requestAnimationFrame', `return ${expression}`)(
      document, requestAnimationFrame),
    send: async (_, { type }) => {
      if (type !== 'mousePressed' || ++presses <= misses) return;
      for (const run of heard.splice(0)) run();
      state.value = 'tui';
    },
  } };
}

test('a press that lands beside the surface control is sent again until it reaches it', async () => {
  for (const misses of [0, 1, 3]) {
    const { state, tab } = tabThatMisses(misses);
    await pressSurface(tab, 'tui');
    deepEqual([state.value, state.presses], ['tui', misses + 1]);
  }
});

test('a control no press reaches is named', async () => {
  await rejects(pressSurface(tabThatMisses(Infinity).tab, 'tui'), /No press reached .*value=tui/);
});

test('a control that is hidden or has something over it is never pressed, and is named', async () => {
  await Promise.all([{ seen: () => false }, { clear: () => false }].map(async (page) => {
    const { state, tab } = tabThatMisses(0, page);
    await rejects(pressSurface(tab, 'tui'), /value=tui\] to be visible with nothing over it/);
    deepEqual([state.value, state.presses], ['web', 0]);
  }));
});

test('a press with the pointer never goes to what lies over its target, and the error says so', async () => {
  const { state, tab } = tabThatMisses(0, { clear: () => false });
  const item = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]';
  await rejects(pointerClick(tab, item), /No press reached .*value=tui\]: it is under/);
  equal(state.presses, 0);
});

test('a control something was over is pressed once that is gone', async () => {
  let looks = 0;
  const { state, tab } = tabThatMisses(0, { clear: () => ++looks > 3 });
  await pressSurface(tab, 'tui');
  deepEqual([state.value, state.presses], ['tui', 1]);
});
