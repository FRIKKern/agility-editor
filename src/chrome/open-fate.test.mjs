// Reset says what becomes of words that aren't in the page yet, before the author chooses: Undo reset doesn't bring
// them back. An open text is kept, and a form's words are lost.
import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { textBox } from '../canvas/text-box.js';
import { createM1Page } from '../model/m1-page.js';
import { fateOf, finishText } from './open-fate.js';
import { mountReset } from './standalone-reset.js';
import { HOLDS_CHANGES } from './standalone-save-state.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const BACK = 'Your edits will be removed. Undo reset brings them back.';
const LOST = ' The words in a form or field you haven’t applied will be lost. This can’t be undone.';
const KEPT = ' The text you have open isn’t lost: it will be in Recovered text.';

for (const [holds, value, want] of /** @type {[string[], string, string][]} */ ([[[], 'Words', BACK],
  [['text'], 'Words', BACK + KEPT], [['text'], ' ', BACK], [['rest'], 'Words', BACK + LOST],
  [['text', 'rest'], 'Words', BACK + LOST + KEPT]])) {
  test(`Reset, with changes in ${holds.join(' and ') || 'nothing'}${value.trim() ? '' : ', emptied'}`, () => {
    const { document } = new JSDOM('<bp-agility><p data-slot="agility-text"></p></bp-agility>'
      + '<i id=reset></i><p id=reset-status></p><i id=undo-reset></i><b id=reset-dialog></b>'
      + '<p id=reset-detail></p>').window;
    Object.assign(document.querySelector('[data-slot=agility-text]'), { value });
    Object.assign(document.querySelector('bp-agility'), { [HOLDS_CHANGES]: which => holds.includes(which) });
    mountReset(document, /** @type {any} */ ({ isBusy: () => false, isStart: () => false,
      current: () => ({ section: createM1Page() }) }));
    document.getElementById('reset').click();
    equal(document.getElementById('reset-detail').textContent, want);
  });
}

test('a text typed back to what it was is nothing to keep, and one that is written in is', () => {
  const { document } = new JSDOM('<bp-agility></bp-agility>').window, el = document.querySelector('bp-agility');
  const { box } = textBox(document,
    /** @type {any} */ ({ multiline: true, label: 'Paragraph', words: 'As it was.' }), 'As it is now.', '');
  el.append(box);
  Object.assign(el, { [HOLDS_CHANGES]: which => which === 'text' });
  equal(fateOf(el), KEPT.trim());
  box.value = ' As it was. ';
  equal(fateOf(el), '');
});

test('a text the author is still in is finished before anything is said of it', async () => {
  const { document } = new JSDOM('<bp-agility></bp-agility>', { pretendToBeVisual: true }).window;
  const el = document.querySelector('bp-agility');
  const { box } = textBox(document,
    /** @type {any} */ ({ multiline: true, label: 'Paragraph', words: '' }), 'Mine', '');
  el.append(box);
  /** @type {string[]} */ const order = [];
  box.addEventListener('blur', () => queueMicrotask(() => order.push('finished')));
  finishText(el, () => order.push('asked without a text'));
  box.focus();
  await new Promise(done => { finishText(el, () => { order.push('asked'); done(null); }); });
  deepEqual(order, ['asked without a text', 'finished', 'asked']);
});
