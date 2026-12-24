// A press that was meant for a field can hit a block in the page, when the panel's form moves meanwhile. The block is
// chosen then and no text is open: each letter that comes is said not to be written, as after Enter
// (src/element/say-letters.js). Without a browser: where a press lands is tried in Chrome, on GitHub.
import { deepEqual, doesNotMatch, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const PICTURE = 'img', LINK = 'a1';
const said = (/** @type {string} */ letter) =>
  `“${letter}” was not written: no text is open. Choose a text and press Enter to write.`;

/** The start page, drawn, with a mouse. @param {any} t @param {(section: any) => void} [change] */
async function open(t, change) {
  const { getComputedStyle } = view, section = startPage();
  change?.(section);
  const me = await own(t, [], { section }), { editor } = me;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  draw(view, canvas);
  const hand = mouse(view, quiet);
  return { ...me, canvas,
    note: () => editor.querySelector('[data-slot=agility-key-note]').textContent,
    lifted: () => editor.querySelectorAll('[aria-grabbed=true]').length,
    texts: () => editor.querySelectorAll('[data-slot=agility-text]').length,
    /** A press on the block, beside its words. @param {string} id */
    async press(id) {
      const node = canvas.querySelector(`[data-block-id="${id}"]`);
      await hand.click(node.querySelector('img, a') ?? node.firstElementChild, placeOf(canvas, id, 0));
    },
    async paste(/** @type {string} */ words) {
      me.box().dispatchEvent(Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
        { clipboardData: { files: [], types: ['text/plain'], getData: () => words } }));
      await quiet();
    } };
}

for (const id of [PICTURE, LINK]) {
  test(`a press on ${id}, and then letters: each is said not to be written`, async (t) => {
    const me = await open(t), before = me.editor.section;
    await me.press(id);
    deepEqual([me.caret(), me.texts()], [[id], 0], 'the block is chosen, and no text is open');
    equal(me.note(), '');
    for (const letter of 'Zq') {
      await me.key(letter);
      equal(me.note(), said(letter));
    }
    deepEqual(me.editor.section, before);
  });

  test(`a press on ${id}, and then words that are pasted: they are named`, async (t) => {
    const me = await open(t), before = me.editor.section;
    await me.press(id);
    await me.paste('Two words');
    equal(me.note(), said('Two words'));
    deepEqual(me.editor.section, before);
  });

  test(`a letter, a new press on ${id}, and Space picks the block up`, async (t) => {
    const me = await open(t);
    await me.press(id);
    await me.key('Z');
    equal(me.note(), said('Z'));
    await me.press(id);
    await me.key(' ');
    equal(me.lifted(), 1);
    match(me.note(), /^Lifted /);
    // A letter then puts it down where it was, as after Enter, and is named.
    await me.key('Z');
    deepEqual([me.lifted(), me.note()], [0, said('Z')]);
  });

  test(`a press on ${id}, an arrow, and then a letter: nothing is said`, async (t) => {
    const me = await open(t);
    await me.press(id);
    await me.key('ArrowUp');
    await me.key('Z');
    doesNotMatch(me.note(), /was not written/);
  });
}

test('on a locked page the reason stays, and no letter is told to press Enter', async (t) => {
  const me = await open(t);
  me.editor.readOnly = true;
  await quiet();
  await me.press('p1');
  equal(me.note(), 'This page can’t be edited now.');
  await me.key('Z');
  await me.paste('Two words');
  equal(me.note(), 'This page can’t be edited now.');
  await me.press(PICTURE);
  await me.key('Z');
  doesNotMatch(me.note(), /press Enter/);
});

test('an empty text still opens with its first letter', async (t) => {
  const me = await open(t, (section) => { section.blocks[1].text = ''; });
  await me.press(PICTURE);
  me.editor.focusBlock('p1');
  await quiet();
  equal(me.texts(), 0);
  await me.key('Z');
  await me.type('Z');
  deepEqual(me.caret(), ['p1', 'Z', 1, 1]);
  doesNotMatch(me.note(), /was not written/);
});
