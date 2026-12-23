// An open text when another page takes its place: Reset and Undo reset say that it is kept, whatever else is lost, and
// it counts only with words of its own.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { textBox } from '../canvas/text-box.js';
import { resetLoses, undoLoses } from './lost-words.js';
import { finishText, openText } from './open-fate.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const KEPT = ' The open text goes to Recovered text.';

test('Reset and Undo reset say what is kept, after what is lost', () => {
  for (const held of [{}, { words: true }, { picture: true }, { words: true, picture: true }]) {
    const text = { ...held, text: true };
    for (const yours of ['edits', '']) for (const kept of [false, true]) {
      equal(resetLoses(yours, text, kept), resetLoses(yours, held, kept) + KEPT);
    }
    equal(undoLoses(text), undoLoses(held) + KEPT);
    ok(!undoLoses(held).includes('Recovered'));
  }
});

test('a text typed back to what it was is nothing to keep, and one that is written in is', () => {
  const { document } = new JSDOM('<bp-agility></bp-agility>').window, el = document.querySelector('bp-agility');
  const { box } = textBox(document,
    /** @type {any} */ ({ multiline: true, label: 'Paragraph', words: 'As it was.' }), 'As it is now.', '');
  el.append(box);
  equal(openText(el), true);
  box.value = ' As it was. ';
  equal(openText(el), false);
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
