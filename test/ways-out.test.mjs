// The words are kept whatever way the author leaves a text. They are in the page and stored after it, or the author has
// been asked. Every kind of text has the same box: every-letter-kinds.test.mjs works in all of them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { pageOfTexts, TEXTS } from '../test-support/every-kind-of-text.mjs';
import { everyLetter } from '../test-support/every-letter.mjs';
import { momentsOut } from '../test-support/every-letter-moments.mjs';
import { agility, barButton, press } from '../test-support/every-letter-page.mjs';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const { document } = view, NEW = ' kept words', TITLE = TEXTS.title;
/** @typedef {Awaited<ReturnType<typeof own>>} Me */
const go = async (/** @type {any} */ at) => { at.focus(); await quiet(); };
const button = (/** @type {Me} */ me) => barButton(me.editor);

/** @type {Record<string, (me: Me) => Promise<unknown>>} */
const OUT = {
  Esc: (me) => me.key('Escape'),
  Tab: async (me) => { await me.key('Tab'); await go(button(me)); },
  'a press beside': (me) => press(me.editor.querySelector('[data-slot=agility-canvas]')),
  'a button in the editor’s bar': (me) => press(button(me)),
  'closing the keyboard': async (me) => { me.box().blur(); await quiet(); },
  'another width': async (me) => {
    me.editor.frame = me.editor.frame === 'wide' ? 'compact' : 'wide';
    await quiet();
  },
};
const has = (/** @type {any} */ section, /** @type {string} */ id) =>
  JSON.stringify(section.blocks.find((/** @type {any} */ at) => at.id === id)).includes(NEW);

for (const [way, out] of Object.entries(OUT)) {
  test(`the words are kept by ${way}`, async (t) => {
    const me = await own(t, [], pageOfTexts());
    await me.open(TITLE);
    assert.equal(me.box().localName, 'textarea');
    me.box().setSelectionRange(1, 1);
    await me.type(NEW);
    await out(me);
    assert.ok(has(me.editor.section, TITLE), 'in the page');
    await me.settle();
    assert.ok(has(me.stored(), TITLE), 'and stored');
    me.undo();
    assert.ok(!has(me.editor.section, TITLE), 'in one step');
  });
}

test('another window leaves the text open, and the author is asked before the page goes', async (t) => {
  const me = await own(t, [], pageOfTexts());
  await me.open(TITLE);
  assert.equal(me.warns(), false, 'nothing is written yet');
  me.box().setSelectionRange(1, 1);
  await me.type(NEW);
  const box = me.box(), hasFocus = document.hasFocus;
  t.after(() => { document.hasFocus = hasFocus; });
  document.hasFocus = () => false;
  box.dispatchEvent(new view.Event('blur'));
  await quiet();
  assert.ok(box.isConnected && box.value.includes(NEW), 'the text is as it was');
  assert.equal(me.warns(), true, 'a reload or a closed tab asks first');
  document.hasFocus = hasFocus;
  await me.key('Escape');
  assert.ok(has(me.editor.section, TITLE));
  await me.settle();
  assert.equal(me.warns(), false, 'all is stored');
});

for (const [where, way] of Object.entries(WAYS)) {
  for (const out of ['Tab', 'closing the keyboard']) {
    for (const [name, steps] of Object.entries(momentsOut(out))) {
      test(`${where}: ${name}`, async (t) => { assert.ok(await everyLetter(agility(await way(t)), steps)); });
    }
  }
}
