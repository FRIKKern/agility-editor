// A page with a mouse, and what its bar says of somebody else's change and of letters that were not written
// (test/bar-stays-read.test.mjs, test/bar-read-once.test.mjs). Without a browser.
import { equal, ok } from 'node:assert/strict';
import { draw, mouse, placeOf } from './drawn-page.mjs';
import { quiet, view } from './held-saves.mjs';
import { slow } from './slow-app.mjs';

const doc = view.document;
export const TAKEN = 'Somebody else changed this text. Their words are here now.';
export const THERE = 'Somebody else changed the text in Paragraph “Theirs”. Their words are there now.';
const wait = setTimeout;
/** By the real clock, also in a test that holds the time. */
export const later = (ms = 70) => new Promise((done) => { wait(done, ms); });

/** @param {any} t @param {(t: any) => Promise<any>} way */
export async function page(t, way) {
  const { getComputedStyle } = view, me = await way(t), { editor } = me;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  const canvas = editor.querySelector('[data-slot=agility-canvas]'), hand = mouse(view, quiet);
  draw(view, canvas);
  return { ...me, canvas,
    note: () => editor.querySelector('[data-slot=agility-key-note]').textContent,
    /** What can be seen of the bar's own place for words. @returns {string[]} */
    seen: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')]
      .filter((each) => !each.closest('[hidden]')).map((each) => each.textContent.trim()).filter(Boolean),
    block: (/** @type {string} */ id) => editor.section.blocks.find((/** @type {any} */ at) => at.id === id),
    /** One click by mouse: in the words of a block, or beside them all. @param {string} [id] */
    async click(id, letter = 2) {
      const node = id ? canvas.querySelector(`[data-block-id=${id}]`) : canvas;
      const on = id ? node.querySelector('textarea, img, a') ?? node.firstElementChild : canvas;
      await hand.click(on, id ? placeOf(canvas, id, letter) : { x: 1, y: 1 });
      await later();
    },
    /** Somebody else's step. @param {string} id @param {object} set */
    async others(id, set) {
      ok(editor.apply({ op: 'patch-block', id, set }, 'Changed'), 'the change is taken');
      await quiet();
      if (way === slow) await me.settle();
    },
    /** The text that is open. */
    open: () => doc.activeElement?.closest('[data-slot=agility-text]')
      && /** @type {any} */ (doc.activeElement.closest('[data-block-id]')).dataset.blockId };
}
/** The author is in "Draft", has written nothing, and somebody else changes it. @param {any} me */
export async function taken(me) {
  await me.click('h1');
  equal(me.open(), 'h1');
  await me.others('h1', { text: 'Theirs' });
  equal(me.note(), TAKEN);
  await later(); // it is read out by then
}
