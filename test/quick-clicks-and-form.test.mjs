// The author writes in "Edit paragraph" and in the panel's Text field for the same paragraph, and then clicks quickly
// from text to text and writes in each. The end of the first press puts all of it in the page: the older words, the
// newer ones over them, and then the text that was clicked opens. No letter is lost, none is stored twice, and each
// edit is one Undo.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { paragraphRuns } from '../src/model/paragraph-runs.js';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, FORM = '[aria-label="Edit paragraph"][role=group]';
const later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });
const PANELS = [{ id: 'block-inspector', mount: mountBlockInspector },
  { id: 'binding', mount(/** @type {any} */ { editor, details, setFields, onBusy }) {
    const binding = mountBindingPanel(editor, details, { onFields: setFields });
    onBusy((/** @type {boolean} */ busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
    return binding.load;
  } }];
const START = ['The lamp', 'Second', 'Third'];

/** @param {import('node:test').TestContext} t */
async function page(t) {
  const blocks = START.map((text, i) => ({ id: `p${i + 1}`, type: 'paragraph', text }));
  const section = { type: 'section', id: 's1', blocks, layout: { mode: 'place', article: true,
    compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: { wide: {
      cols: 24, ref: true, places: Object.fromEntries(blocks.map(({ id }, i) => [id,
        { area: [i * 2 + 1, 5, i * 2 + 3, 21] }])) } } } };
  const { getComputedStyle } = view, me = await own(t, PANELS, /** @type {any} */ ({ section })), { editor } = me;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  const canvas = editor.querySelector('[data-slot=agility-canvas]'), hand = mouse(view, quiet);
  draw(view, canvas);
  const write = async (/** @type {any} */ box, /** @type {string} */ value) => {
    box.focus();
    await quiet();
    box.value = value;
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    await quiet();
  };
  const wordsOf = (/** @type {any} */ block) => block.text
    ?? paragraphRuns(block.content)?.map(({ text }) => text).join('');
  return { ...me, canvas,
    /** What each block says, and that it says it in one place. */
    texts(/** @type {any} */ from = editor.section) {
      for (const block of from.blocks) assert.ok(!('text' in block && 'content' in block), JSON.stringify(block));
      return from.blocks.map(wordsOf);
    },
    boxes: () => [...canvas.querySelectorAll('[data-slot=agility-text]')].map(({ value }) => value),
    form: () => /** @type {any} */ (doc.querySelector(`${FORM} textarea`)),
    async openForm() {
      editor.focusBlock('p1');
      await quiet();
      /** @type {any} */ (doc.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]')).click();
      await quiet();
    },
    inForm: (words = 'In the form') => write(doc.querySelector(`${FORM} textarea`), words),
    inField: (words = 'In the field') => write(doc.querySelector(
      '[data-slot=agility-block-inspector] [data-block-type]:not([hidden]) textarea[name=text]'), words),
    /** A click at letter `n`, and letters at once: the press isn't waited out. */
    async click(/** @type {string} */ id, /** @type {string} */ letters, n = 0) {
      const node = canvas.querySelector(`[data-block-id="${id}"]`);
      await hand.click(node.querySelector('textarea') ?? node.firstElementChild, placeOf(canvas, id, n));
      for (const key of letters) {
        const at = me.box(), press = new view.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        if (at.dispatchEvent(press) && at === me.box()) await me.type(key);
        await quiet();
      }
    } };
}
/** @typedef {Awaited<ReturnType<typeof page>>} Me */

/** The form's words and the field's, by which was written last. @type {Record<string, (me: Me) => Promise<string>>} */
const BOTH = {
  'the form, then the field': async (me) => {
    await me.inForm();
    await me.inField();
    return 'In the field';
  },
  'the field, then the form': async (me) => {
    await me.inField();
    await me.inForm();
    return 'In the form';
  },
};
/** Where the author clicks and what they write there, and the page after each of those edits.
 * @type {[string, [string, string, number][], string[][]][]} */
const CLICKS = [
  ['two texts', [['p2', 'ab', 3], ['p3', 'c', 5]], [['Secabond', 'Third'], ['Secabond', 'Thirdc']]],
  ['two texts and back', [['p2', 'a', 0], ['p3', 'b', 0], ['p2', 'c', 7]],
    [['aSecond', 'Third'], ['aSecond', 'bThird'], ['aSecondc', 'bThird']]],
  ['two texts, one of them twice', [['p3', 'x', 2], ['p2', 'y', 1], ['p2', 'z', 4], ['p3', 'w', 6]],
    [['Second', 'Thxird'], ['Syeczond', 'Thxird'], ['Syeczond', 'Thxirdw']]],
];

for (const [how, write] of Object.entries(BOTH)) for (const [where, clicks, pages] of CLICKS) {
  for (const saves of ['at once', 'last']) {
    test(`${how}, and quick clicks in ${where}, with the saves answered ${saves}`, async (t) => {
      const me = await page(t);
      await me.openForm();
      const newest = await write(me), older = newest === 'In the form' ? 'In the field' : 'In the form';
      for (const click of clicks) {
        await me.click(...click);
        if (saves === 'at once') await me.answer();
      }
      await me.key('Escape');
      await later();
      await me.settle();
      assert.ok(!me.form(), 'the form is closed');
      assert.deepEqual(me.boxes(), []);
      const all = [START, [older, ...START.slice(1)], [newest, ...START.slice(1)],
        ...pages.map((rest) => [newest, ...rest])];
      assert.deepEqual(me.texts(), all.at(-1));
      assert.deepEqual(me.texts(me.stored()), all.at(-1), 'and that is what is saved');
      const seen = [me.texts()];
      while (me.undo() && seen.length < 12) {
        await quiet();
        await later();
        seen.unshift(me.texts());
      }
      assert.deepEqual(seen, all, 'one Undo for each edit');
      await me.settle();
    });
  }
}

for (const [how, write] of Object.entries(BOTH)) {
  test(`${how}, a text that was refused, and quick clicks there and in another: each has its place`, async (t) => {
    const me = await page(t), { editor } = me;
    await me.open('p2');
    await me.type(' mine');
    assert.ok(editor.apply({ op: 'patch-block', id: 'p2', set: { text: 'Theirs' } }, 'Changed'));
    me.box().blur();
    await later();
    await me.settle();
    assert.deepEqual(me.boxes(), ['Second mine'], 'refused, it is open with its words');
    await me.openForm();
    const newest = await write(me);
    await me.click('p3', 'c', 5);
    await me.click('p2', 'x', 0);
    await me.click('p3', 'd', 6);
    await later();
    await me.key('Escape');
    await later();
    await me.settle();
    assert.ok(!me.form(), 'the form is closed');
    assert.deepEqual([me.texts(), me.boxes()], [[newest, 'xSecond mine', 'Thirdcd'], []]);
    assert.deepEqual(me.texts(me.stored()), me.texts());
  });
}
