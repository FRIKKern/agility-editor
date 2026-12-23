// The words are kept whatever way the author leaves a text: every kind of text on the canvas, every way out. They are
// in the page and stored after it, or the author has been asked.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { everyLetter, momentsOut } from '../test-support/every-letter.mjs';
import { agility, barButton, press } from '../test-support/every-letter-page.mjs';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const { document } = view, NEW = ' kept words';
/** Which block a text is in. @type {Record<string, string>} */
const TEXTS = { title: 'h1', heading: 'h2', paragraph: 'p1', quote: 'q1', caption: 'img', 'button words': 'a1' };
function page() {
  const section = startPage(), { wide, compact } = /** @type {any} */ (section.layout.frames);
  /** @type {any[]} */ const more = [{ type: 'heading', id: 'h2', level: 2, heading: 'A part' },
    { type: 'quote', id: 'q1', text: 'Said' }, { type: 'divider', id: 'd1' }];
  section.blocks.push(...more);
  more.forEach(({ id }, i) => {
    wide.places[id] = { area: [20 + i, 5, 21 + i, 21] };
    if (compact.places) compact.places[id] = { area: [40 + i, 1, 41 + i, 9] };
  });
  return { section };
}

/** @typedef {Awaited<ReturnType<typeof own>>} Me */
const block = (/** @type {Me} */ me, /** @type {string} */ id) => me.editor.querySelector(`[data-block-id="${id}"]`);
const go = async (/** @type {any} */ at) => { at.focus(); await quiet(); };
const button = (/** @type {Me} */ me) => barButton(me.editor);

/** @type {Record<string, (me: Me) => Promise<unknown>>} */
const OUT = {
  Esc: (me) => me.key('Escape'),
  Enter: (me) => me.key('Enter'),
  'Cmd+Enter': (me) => me.key('Enter', { metaKey: true }),
  Tab: async (me) => { await me.key('Tab'); await go(button(me)); },
  'a press beside': (me) => press(me.editor.querySelector('[data-slot=agility-canvas]')),
  'a press on another text': (me) => press(block(me, me.box().closest('[data-block-id=p1]') ? 'h2' : 'p1')),
  'a press on the picture': (me) => press(block(me, 'img').querySelector('img')),
  'a press on a block without words': (me) => press(block(me, 'd1')),
  'a button in the editor’s bar': (me) => press(button(me)),
  'a button on the page': (me) => {
    const at = document.createElement('button');
    me.editor.after(at);
    return press(at);
  },
  'closing the keyboard': async (me) => { me.box().blur(); await quiet(); },
  'another width': async (me) => {
    me.editor.frame = me.editor.frame === 'wide' ? 'compact' : 'wide';
    await quiet();
  },
};
const has = (/** @type {any} */ section, /** @type {string} */ id) =>
  JSON.stringify(section.blocks.find((/** @type {any} */ at) => at.id === id)).includes(NEW);

for (const [text, id] of Object.entries(TEXTS)) for (const [way, out] of Object.entries(OUT)) {
  if (text === 'quote' && way === 'Enter') continue; // a new line in it, and no way out
  test(`${text}: the words are kept by ${way}`, async (t) => {
    const me = await own(t, [], page());
    await me.open(id);
    assert.equal(me.box().localName, 'textarea');
    me.box().setSelectionRange(1, 1);
    await me.type(NEW);
    await out(me);
    assert.ok(has(me.editor.section, id), 'in the page');
    await me.settle();
    assert.ok(has(me.stored(), id), 'and stored');
    me.undo();
    assert.ok(!has(me.editor.section, id), 'in one step');
  });
}

for (const [text, id] of Object.entries(TEXTS)) {
  test(`${text}: another window leaves the text open, and the author is asked before the page goes`, async (t) => {
    const me = await own(t, [], page());
    await me.open(id);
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
    assert.ok(has(me.editor.section, id));
    await me.settle();
    assert.equal(me.warns(), false, 'all is stored');
  });
}

for (const [where, way] of Object.entries(WAYS)) {
  for (const out of ['Tab', 'a press beside the text', 'a button in the bar', 'closing the keyboard']) {
    for (const [name, steps] of Object.entries(momentsOut(out))) {
      test(`${where}: ${name}`, async (t) => { assert.ok(await everyLetter(agility(await way(t)), steps)); });
    }
  }
}
