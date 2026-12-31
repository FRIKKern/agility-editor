// A move in an article waits for the app's answer (`accept`, contract 0.2), and a save ends first. The author has gone
// on to another block or to another view by the time the move is lost. The canvas then shows what a fresh drawing of the
// page shows, and the bar still says that the move is lost.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { readingOrder } from '../src/model/place.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { saving } from '../test-support/move-in-save.mjs';

const ALT = { altKey: true }, RELEASE = ['Alt', {}, 'keyup'];
/** The block that is moved, and the keys. @type {Record<string, Record<string, [string, any[]]>>} */
const WAYS = {
  wide: {
    'Alt+arrow': ['h1', [['ArrowRight', ALT], RELEASE]],
    'Alt+arrow, twice': ['h1', [['ArrowRight', ALT], ['ArrowRight', ALT], RELEASE]],
    'Alt+arrow, down': ['h1', [['ArrowDown', ALT], RELEASE]],
    'Shift+arrow': ['h1', [['ArrowLeft', { shiftKey: true }], ['Shift', {}, 'keyup']]],
    Space: ['h1', [[' '], ['ArrowRight'], [' ']]],
    // Past the block below, which goes up.
    'Space, down': ['img', [[' '], ['ArrowDown'], ['ArrowDown'], ['ArrowDown'], ['ArrowDown'], [' ']]],
    // An article takes a block sideways once it is carried 80 px (motion.js). In Compact it goes by the measures of the
    // others, which jsdom doesn't have.
    pointer: ['h1', []],
  },
  // Here a block is as wide as the page: it goes up and down only.
  compact: {
    'Alt+arrow, down': ['h1', [['ArrowDown', ALT], RELEASE]],
    'Shift+arrow': ['h1', [['ArrowLeft', { shiftKey: true }], ['Shift', {}, 'keyup']]],
    'Space, down': ['a1', [[' '], ['ArrowDown'], [' ']]],
  },
};
const THEN = {
  'another block is chosen': (/** @type {any} */ page) => page.editor.focusBlock('p1'),
  'another view is opened': (/** @type {any} */ page, /** @type {string} */ frame) =>
    page.app.setViewport(frame === 'wide' ? 'compact' : 'wide'),
};
const ENDS = {
  'no answer in time': async (/** @type {any} */ page, /** @type {any} */ t) => { t.mock.timers.tick(10_000); await page.flush(); },
  'a no': (/** @type {any} */ page) => page.answers('no'),
  'a yes beside an app’s own box': async (/** @type {any} */ page) => {
    const box = page.canvas.ownerDocument.createElement('textarea');
    box.setAttribute('data-agility-unsaved', 'true');
    page.block('p1').append(box);
    await page.answers('yes');
    assert.ok(box.isConnected);
    box.remove();
  },
};

for (const [frame, ways] of Object.entries(WAYS)) for (const [way, [who, keys]] of Object.entries(ways))
  for (const [then, go] of Object.entries(THEN)) for (const [end, ends] of Object.entries(ENDS)) {
    test(`${frame}, ${way}: ${then}, and then ${end}`, async (t) => {
      const start = startPage();
      const page = await saving(t, false, { ...initialPage(), sections: [start], readingOrder: readingOrder(start) });
      const { app, editor, canvas, block, asked, key, flush, saved, bar } = page;
      const shown = () => [...canvas.querySelectorAll('[data-block-id]')].map((/** @type {any} */ { dataset, style }) =>
        [dataset.blockId, dataset.area, style.gridArea, style.marginBlockStart].join(' '));
      app.setViewport(frame);
      editor.focusBlock(who);
      block(who).focus();
      for (const [name, how, type] of keys) { key(name, how, type); await flush(); }
      if (way === 'pointer') { page.drag(100); await sleep(40); await flush(); }
      assert.equal(asked.length, 1, 'the app is asked');
      assert.equal(page.held(), false, 'the hand lets go before the app answers');
      if (way === 'pointer') assert.notEqual(block(who).dataset.area,
        editor.section.layout.frames.wide.places[who].area.join());
      const { section } = editor;
      await go(page, frame);
      await flush();
      await saved();
      await ends(page, t);
      assert.equal(page.held(), false, 'the hand has let go');
      const seen = shown();
      assert.deepEqual(editor.section, section);
      // A step with Alt that the app says no to is told in the app's own words.
      assert.match(bar(), way.startsWith('Alt') && end === 'a no' ? /^No room$/
        : end === 'no answer in time' ? /^No answer came\. / : /^Could not (move|resize) /);
      editor.refreshValues();
      assert.deepEqual(seen, shown(), 'as the page is');
    });
  }
