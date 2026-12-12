// A heading filled from “title”, a field the draft no longer has, at 390 px in light and dark: the canvas and Block
// content name the field in quotes, as Fill from a field does. Stop filling it, then Undo by keys: the block is bound
// to the missing field again and the saved draft still has no such field. The canvas block's own edit note, its hover
// and what a screen reader adds, names the field the same way. Set AGILITY_EVIDENCE_DIR for the shots.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { journeyTab, saveEvidence } from '../test-support/journey-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, MOD, SEEN, is, keyboard, waiter } from './lib/keyboard-journey.mjs';

const WORDS = '[“title”: the document no longer has this field]';
const NOTE = 'Filled from “title”, which the document no longer has. '
  + 'Stop filling this block to edit these words here.';
const CANVAS_NOTE = 'Filled from “title”, which the document no longer has. '
  + 'Stop filling this block to edit these words.';
const GONE = 'This block is filled from “title”, which the document no longer has.';
// The canvas words, Block content's box and hint, the panel's line, no sideways scroll, and the block's note twice.
const EVERY = [WORDS, WORDS, NOTE, GONE, true, CANVAS_NOTE, CANVAS_NOTE];
const LINE = '#field-binding [data-slot=agility-current-binding]';
const STOP = '#field-binding ui-button[aria-label="Stop filling this block"] [data-slot=button]';
const SHOWN = `(() => {
  const input = document.querySelector('[data-slot=agility-block-inspector] input[name=heading]');
  const note = input.closest('ui-field').querySelector('ui-field-description');
  const block = document.querySelector('[data-block-id=h1]');
  return [block.querySelector('h1').textContent, input.value, note.hidden ? '' : note.textContent,
    document.querySelector('${LINE}').textContent, document.documentElement.scrollWidth <= innerWidth,
    block.title, block.getAttribute('aria-description')];
})()`;

test('a missing field is named in quotes, and Undo of Stop filling leaves it missing', {
  skip: !findChrome(), timeout: 180000,
}, async (t) => {
  const tab = await journeyTab(t);
  const { evaluate, send, server } = tab;
  const wait = waiter(evaluate);
  const { press } = keyboard(send);
  const draftUrl = new URL('/api/draft', server.url);
  const draft = async () => (await fetch(draftUrl)).json();
  const put = async (fields) => {
    const body = JSON.stringify({ section, fields });
    assert.equal((await fetch(draftUrl, { method: 'PUT', body })).status, 200);
  };
  const { section } = await draft();
  section.blocks.find(({ id }) => id === 'h1').binding = { field: 'title' };
  for (const scheme of ['light', 'dark']) {
    await t.test(scheme, async () => {
      await send('Page.navigate', { url: 'about:blank' });
      const metrics = { width: 390, height: 844, deviceScaleFactor: 1, mobile: false };
      await send('Emulation.setDeviceMetricsOverride', metrics);
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      // Filled from Title, then a save from elsewhere drops the field and keeps the binding.
      await put([{ name: 'title', title: 'Title', type: 'string' }]);
      await put([]);
      assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
      await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false
        && !!customElements.get('ui-select')`);
      await evaluate(`${EDITOR}.select(['h1'])`);
      await wait(`!!document.querySelector('${LINE}')?.textContent`);
      assert.deepEqual(await evaluate(SHOWN), EVERY, 'canvas, Block content, the panel');
      await evaluate(`document.querySelector('[data-block-id=h1]').scrollIntoView({ block: 'start' })`);
      await saveEvidence(tab, `missing-words-390-${scheme}`);

      // Stop filling by keyboard, then Undo by keys: back to the missing field, and no field is made for it.
      // From the line that names the field, Tab passes Add field back and reaches Stop filling.
      await evaluate(`document.querySelector('${LINE}').focus()`);
      await press('Tab');
      await press('Tab');
      await wait(is(STOP));
      assert.deepEqual(await evaluate(SEEN), [true, true, true], 'Stop filling this block, with its ring');
      await press('Enter');
      await wait(`!${EDITOR}.section.blocks.find(({ id }) => id === 'h1').binding && ${EDITOR}.readOnly === false`);
      assert.equal((await draft()).section.blocks.find(({ id }) => id === 'h1').binding, undefined);
      await press('z', MOD);
      await wait(`document.querySelector('${LINE}').textContent === ${JSON.stringify(GONE)}
        && ${EDITOR}.readOnly === false`);
      const saved = await draft();
      assert.deepEqual([saved.section.blocks.find(({ id }) => id === 'h1').binding, saved.fields],
        [{ field: 'title' }, []], 'the saved draft is as it was: bound, and the field still missing');
      assert.equal(await evaluate(`${EDITOR}.redoTitle()`), 'Redo Stopped filling from “title”');
      assert.deepEqual(await evaluate(SHOWN), EVERY, 'and every place says so again');
      await evaluate(`document.querySelector('${LINE}').scrollIntoView({ block: 'center' })`);
      await saveEvidence(tab, `undo-stop-filling-390-${scheme}`);
    });
  }
});
