// Somebody who clicks quickly from text to text in an app that takes its time to answer (`accept`), and then goes to a
// field outside the page (test/quick-clicks.test.mjs, test/quick-places.test.mjs).
import { equal, ok } from 'node:assert/strict';
import { draw, mouse, placeOf } from './drawn-page.mjs';
import { later, quiet, slow, view } from './slow-app.mjs';

/** @param {any} t @param {any[]} [blocks] */
export async function open(t, blocks) {
  const { getComputedStyle, document } = view, me = await slow(t, blocks), { canvas, editor } = me;
  const hand = mouse(view, quiet), field = document.createElement('input');
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, canvas);
  document.body.append(field);
  /** Focus that the page took while the author was in the field. */ let taken = 0;
  canvas.addEventListener('focusin', () => { taken++; });
  const answered = async (/** @type {boolean} */ well = true) => {
    if (!well) me.fail('no');
    await me.answer();
    me.fail('');
    await later(35);
    equal(view.document.activeElement === field, true, 'the author is still in the field');
    equal(taken, 0, 'and was there all the while');
  };
  return { ...me, field, answered,
    /** What is said of the author's words: those that are lost, and then those that wait or went elsewhere. */
    note: () => [...editor.querySelectorAll('[data-slot=agility-said-line] [data-words]')]
      .sort((a, b) => Number(a.dataset.slot === 'agility-key-note') - Number(b.dataset.slot === 'agility-key-note'))
      .map((at) => at.textContent).filter(Boolean).join(' '),
    /** A click at letter `n` of the text, and letters at once. */
    async click(/** @type {string} */ id, /** @type {string} */ letters, n = 0, line = 0) {
      const node = canvas.querySelector(`[data-block-id="${id}"]`);
      await hand.click(node.querySelector('textarea') ?? node.querySelector('figcaption')
        ?? node.firstElementChild, placeOf(canvas, id, n, line));
      for (const letter of letters) await me.press(letter);
    },
    async out() { field.focus(); await later(); taken = 0; },
    /** Every answer, and a while after it. */
    async end() { for (let i = 0; i < 12; i++) await answered(); },
    change: (/** @type {string} */ id, /** @type {string} */ text) =>
      ok(editor.apply({ op: 'patch-block', id, set: { text } }, 'Changed')) };
}
