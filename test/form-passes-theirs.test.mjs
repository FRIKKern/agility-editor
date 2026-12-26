// "Edit paragraph" is open, and somebody else has changed the paragraph. Words the author only comes by on the way back
// to the first ones are no choice of theirs, so the page's stand (docs/TEXT-OWNER.md).
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { REPLACED } from '../src/chrome/form-said.js';
import { paragraphRuns } from '../src/model/paragraph-runs.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, FORM = '[aria-label="Edit paragraph"][role=group]';
const FIRST = 'The lamp', THEIRS = 'The lamp is', MINE = 'The lamp is on';
const PASSED = 'The paragraph has changed. Applying this puts these words in its place.';
const OLD = 'The paragraph has changed. These are its old words, and they won’t take the place of the new ones.';
const later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });
const PANELS = [{ id: 'binding', mount(/** @type {any} */ { editor, details, setFields, onBusy }) {
  const binding = mountBindingPanel(editor, details, { onFields: setFields });
  onBusy((/** @type {boolean} */ busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
  return binding.load;
} }];

/** The form is open on the last paragraph, with the caret after its words.
 * @param {import('node:test').TestContext} t */
async function page(t, text = FIRST) {
  /** @type {any} */ let live;
  Object.assign(view, { EventSource: class {
    constructor() { live = this; }
    close() {}
  } });
  t.after(() => { Reflect.deleteProperty(view, 'EventSource'); });
  const section = /** @type {any} */ (initialPage().sections[0]);
  section.blocks[1] = { id: 'p1', type: 'paragraph', text };
  const me = await own(t, PANELS, /** @type {any} */ ({ section, watch: true })), { editor } = me;
  const box = () => /** @type {any} */ (doc.querySelector(`${FORM} textarea`));
  const block = () => editor.section.blocks.find((/** @type {any} */ each) => each.id === 'p1');
  const input = async (/** @type {string} */ inputType) => {
    box().dispatchEvent(new view.InputEvent('input', { bubbles: true, inputType }));
    await quiet();
  };
  const it = { ...me, box,
    note: () => box()?.closest(FORM).lastElementChild.textContent,
    said: () => [...doc.querySelectorAll('[data-words]')].filter((each) => !each.closest('[hidden]'))
      .map((each) => each.textContent).filter(Boolean).join(' | '),
    async press(/** @type {string} */ label) {
      /** @type {any} */ (doc.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`)).click();
      await quiet();
    },
    /** The author puts the caret there. */
    caret(at = box().value.length) { box().focus(); box().setSelectionRange(at, at); },
    /** Letter by letter, where the caret is. */
    async write(/** @type {string} */ words) {
      for (const letter of words) {
        box().setRangeText(letter, box().selectionStart, box().selectionEnd, 'end');
        await input('insertText');
      }
    },
    async erase(/** @type {number} */ letters) {
      for (let i = 0; i < letters; i++) {
        const at = box().selectionStart;
        box().setRangeText('', at - 1, at, 'end');
        await input('deleteContentBackward');
      }
    },
    /** The browser's own Undo, which gives the box these words. */
    async gives(/** @type {string} */ words) { box().value = words; await input('historyUndo'); },
    async leave() { doc.querySelector(`${FORM} input`)?.focus(); await quiet(); },
    async choose(/** @type {string} */ id) { editor.select([id]); await quiet(); await later(); },
    /** Somebody else's step. Focus is nowhere then, and in the box again after it. @param {string} next */
    async theirs(next) {
      /** @type {any} */ (doc.activeElement)?.blur();
      await me.settle();
      const prevRev = me.version();
      me.elsewhere(({ section: { blocks } }) => { blocks[1] = { id: 'p1', type: 'paragraph', text: next }; });
      live.onmessage({ data: JSON.stringify({ prevRev, rev: me.version(), actor: 'agent', start: false,
        patch: { op: 'patch-block', id: 'p1', set: { text: next } } }) });
      await later();
      it.caret();
    },
    async back() { /** @type {any} */ (doc.activeElement)?.blur(); me.undo(); await quiet(); await later(); },
    has() {
      const { text: plain, content } = block();
      return plain ?? paragraphRuns(content)?.map((/** @type {any} */ run) => run.text).join('');
    } };
  await it.choose('p1');
  await it.press('Edit paragraph');
  assert.ok(box(), 'the form is open');
  it.caret();
  return it;
}
/** @typedef {Awaited<ReturnType<typeof page>>} Me */
/** @type {Record<string, (me: Me) => Promise<unknown>>} */ const APPLY = {
  'Apply paragraph': (me) => me.press('Apply paragraph'),
  'another block': (me) => me.choose('h1'),
  Escape: async (me) => { me.box().focus(); await me.key('Escape'); },
};
/** The author has written on from the first words, and somebody else has come to some of the same. @param {Me} me */
async function further(me) {
  await me.write(' is on');
  await me.theirs(THEIRS);
  assert.deepEqual([me.box().value, me.note()], [MINE, PASSED]);
}

for (const [how, end] of Object.entries(APPLY)) {
  test(`the author deletes back to the first words, by those in the page; ${how}: the page’s stand`, async (t) => {
    const me = await page(t);
    await further(me);
    await me.erase(6);
    assert.deepEqual([me.box().value, me.note()], [FIRST, OLD]);
    await end(me);
    assert.deepEqual([me.has(), me.said()], [THEIRS, '']);
    await me.settle();
  });
}

test('back to the first words by those in the page, and the box is left: it has the page’s', async (t) => {
  const me = await page(t);
  await further(me);
  await me.erase(6);
  await me.leave();
  assert.deepEqual([me.box().value, me.note()], [THEIRS, '']);
  await me.settle();
});

test('by the page’s words twice and back to the first: what the author then writes is theirs', async (t) => {
  const me = await page(t);
  await further(me);
  await me.erase(4);
  await me.write('s');
  await me.erase(3);
  assert.deepEqual([me.box().value, me.note()], [FIRST, OLD]);
  await me.write('s');
  await me.press('Apply paragraph');
  assert.deepEqual([me.has(), me.said()], ['The lamps', REPLACED]);
  await me.back();
  assert.equal(me.has(), THEIRS);
  await me.settle();
});

test('the author leaves the box with the page’s words in it, then takes the first: a choice', async (t) => {
  const me = await page(t);
  await further(me);
  await me.erase(3);
  assert.deepEqual([me.box().value, me.note()], [THEIRS, '']);
  await me.leave();
  me.caret();
  await me.erase(3);
  assert.deepEqual([me.box().value, me.warns()], [FIRST, true]);
  await me.press('Apply paragraph');
  assert.deepEqual([me.has(), me.said()], [FIRST, REPLACED]);
  await me.back();
  assert.equal(me.has(), THEIRS);
  await me.settle();
});

test('the author ends on the page’s words, and somebody then changes them again: the author’s stay', async (t) => {
  const me = await page(t);
  await further(me);
  await me.erase(3);
  await me.theirs('A lantern');
  assert.deepEqual([me.box().value, me.note()], [THEIRS, PASSED]);
  await me.press('Apply paragraph');
  assert.deepEqual([me.has(), me.said()], [THEIRS, REPLACED]);
  await me.settle();
});

test('left with those words before the page got them, and written on: the author still only comes by', async (t) => {
  const me = await page(t);
  await me.write(' is');
  await me.leave();
  me.caret();
  await me.write(' on');
  await me.theirs(THEIRS);
  await me.erase(6);
  assert.deepEqual([me.box().value, me.note()], [FIRST, OLD]);
  await me.press('Apply paragraph');
  assert.deepEqual([me.has(), me.said()], [THEIRS, '']);
  await me.settle();
});

test('the browser’s Undo goes back to the first words, by those in the page: the page’s stand', async (t) => {
  const me = await page(t, MINE);
  await me.erase(4);
  await me.theirs(THEIRS);
  await me.gives(THEIRS);
  await me.gives(MINE);
  assert.equal(me.note(), OLD);
  await me.press('Apply paragraph');
  assert.deepEqual([me.has(), me.said()], [THEIRS, '']);
  await me.settle();
});

test('the author writes by the page’s words to the first ones: they are the author’s, and it is said', async (t) => {
  const me = await page(t, MINE);
  await me.erase(4);
  await me.theirs(THEIRS);
  await me.write('s on');
  await me.press('Apply paragraph');
  assert.deepEqual([me.has(), me.said()], [MINE, REPLACED]);
  await me.back();
  assert.equal(me.has(), THEIRS);
  await me.settle();
});
