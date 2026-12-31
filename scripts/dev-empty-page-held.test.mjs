// An empty page, another tab saves, and Start again (Reset) is refused: Reset waits for Load in More, and Start again
// on the canvas waits with it, saying why under it, instead of a press that does nothing and says nothing. Load lifts
// both. At 390 dark and 1440 light.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, PAINT, SEEN, is, keyboard, waiter } from './lib/keyboard-journey.mjs';
import { openEditor } from '../test-support/dev-editor-tab.mjs';

const START = '[data-slot=agility-canvas-empty] ui-button[aria-label="Start again"]';
const HELD = 'Load the newer version first';
const empty = (/** @type {any} */ section) => {
  section.blocks = [];
  for (const frame of Object.values(section.layout.frames)) if (frame.places) frame.places = {};
};

for (const [width, scheme] of /** @type {const} */ ([[390, 'dark'], [1440, 'light']])) {
  test(`a refused Start again holds Start again with its reason until Load, ${width} ${scheme}`, {
    skip: !findChrome(), timeout: 90000,
  }, async (t) => {
    const tab = await openEditor(t, width, scheme, empty, process.env.AGILITY_EVIDENCE_DIR);
    const { evaluate, click, send, shot } = tab;
    const { press } = keyboard(send);
    const wait = waiter(evaluate);
    const held = () => evaluate(`(() => {
      const host = document.querySelector('${START}'), why = document.getElementById('start-again-held');
      return [host.hasAttribute('disabled'), why && !why.hidden && why.checkVisibility() ? why.textContent : ''];
    })()`);
    assert.deepEqual(await held(), [false, ''], 'Start again is on');

    // The other tab saves the page.
    assert.equal(await evaluate(`(async () => {
      const draft = await (await fetch('/api/draft')).json();
      const headers = { 'content-type': 'application/json' };
      return (await fetch('/api/draft', { method: 'PUT', headers, body: JSON.stringify(draft) })).status;
    })()`), 200);

    // Start again by keys, then Reset in its dialog: refused, as a save conflict.
    await evaluate(`document.querySelector('${START} [data-slot=button]').focus()`);
    await press('Enter');
    await wait(`document.getElementById('reset-dialog').open === true`);
    for (let i = 0; i < 4 && !(await evaluate(is('#reset-dialog [data-variant=destructive]'))); i++) await press('Tab');
    await press('Enter');
    await wait(`${EDITOR}.getAttribute('draft-unsaved') === 'conflict' && !${EDITOR}.readOnly`);
    assert.deepEqual(await held(), [true, HELD], 'Start again waits, and says why on the canvas');

    // By keys it is still the canvas's stop, its reason is its description, and Enter opens nothing.
    await evaluate(`document.querySelector('${START} [data-slot=button]').focus()`);
    await evaluate(`document.activeElement.scrollIntoView({ block: 'nearest' })`);
    await evaluate(PAINT);
    assert.equal(await evaluate(is(`${START} [data-slot=button]`)), true, 'a held Start again keeps focus');
    assert.equal(await evaluate(`document.activeElement.getAttribute('aria-describedby')`), 'start-again-held');
    assert.equal((await evaluate(SEEN))[1], true, 'Start again is whole in the window');
    assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true, 'no sideways scroll');
    await shot('empty-start-again-held');
    await press('Enter');
    await evaluate(PAINT);
    assert.equal(await evaluate(`document.getElementById('reset-dialog').open === true`), false, 'no dialog');

    // Load takes the newer (empty) page without asking, as nothing is unsaved, and Start again is on again.
    await evaluate(`document.querySelector('#load-newer [data-slot=button]').scrollIntoView({ block: 'center' })`);
    await click('#load-newer [data-slot=button]');
    await wait(`!${EDITOR}.hasAttribute('draft-unsaved')`);
    await wait(`!document.querySelector('${START}').hasAttribute('disabled')`);
    assert.deepEqual(await held(), [false, '']);
  });
}
