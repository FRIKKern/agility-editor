// The press that switches surface in the browser tests reaches the control, or is sent again. Chrome can route a
// press by the layout it drew before a scroll, so the first one may land beside it. A fake page and tab, no browser.
import { deepEqual, equal, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import { pressSurface } from '../test-support/mail-frame.mjs';

/** A tab whose first `misses` presses land beside the control. @param {number} misses */
function tabThatMisses(misses) {
  let presses = 0;
  const state = { value: 'web', get presses() { return presses; } };
  const heard = [];
  const item = {
    dataset: {}, scrollIntoView() {}, getBoundingClientRect: () => ({ x: 10, y: 20, width: 40, height: 20 }),
    addEventListener: (type, run) => { equal(type, 'pointerdown'); heard.push(run); },
  };
  const document = { querySelector: (selector) => {
    equal(selector, '[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]');
    return item;
  } };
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
