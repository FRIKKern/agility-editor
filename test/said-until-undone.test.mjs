// A mouse gives Undo the focus as it goes down, and Undo answers as the mouse comes up. In between, what the page said
// last still stands: where it hung under the row, the page's own words would show through. If no answer comes it goes
// after a while, and focus on anything else outside the canvas takes it away at once.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { sayKey, syncKeyNote } from '../src/element/key-note.js';

const MOVED = 'Moved to block 6 of 10.', UNDID = 'Undid: moved Paragraph.';

/** An editor that has said where a block went, with the focus still on the canvas. @param {any} t */
function open(t) {
  const { window } = new JSDOM(`<main><div data-slot="agility-bar">${['Undo', 'Redo', 'View'].map((name) =>
    `<ui-button aria-label="${name}"><span data-slot="button" tabindex="0">${name}</span></ui-button>`).join('')}</div>
    <div data-slot="agility-canvas" tabindex="0"></div></main>`);
  t.after(() => window.close());
  const { document } = window, find = (/** @type {string} */ at) => /** @type {any} */ (document.querySelector(at));
  const canvas = find('[data-slot=agility-canvas]');
  syncKeyNote(canvas, ['p1']);
  const note = find('[data-slot=agility-key-note]');
  sayKey(canvas, MOVED);
  canvas.focus();
  /** @type {string[]} */ const all = [];
  new window.MutationObserver(() => all.push(note.textContent)).observe(note, { childList: true, characterData: true,
    subtree: true });
  return { canvas, note, all, press: (/** @type {string} */ name) => find(`[aria-label=${name}] span`).focus() };
}

for (const name of ['Undo', 'Redo']) {
  test(`${name} is pressed: the old words stand until the new ones come, and those stay`, async (t) => {
    const { canvas, note, all, press } = open(t);
    press(name);
    await pause(200);
    equal(note.textContent, MOVED, 'while the button is held');
    sayKey(canvas, UNDID);
    await pause(1100);
    deepEqual([note.textContent, all], [UNDID, [UNDID]], 'nothing else was written in between or after');
  });
}

test('without an answer the words go after a while', async (t) => {
  const { note, press } = open(t);
  press('Undo');
  await pause(1300);
  equal(note.textContent, '');
});

test('any other button takes them away at once, so they never lie over what it opens', (t) => {
  const { note, press } = open(t);
  press('View');
  equal(note.textContent, '');
});
