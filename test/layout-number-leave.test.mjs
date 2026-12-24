// A number typed in Layout that isn't in the page yet is the author's: leaving asks, valid or not, also when the field is
// left, on Agility's own page and in an app (docs/TEXT-OWNER.md, rule 5). One that is in the page and saved asks nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const doc = view.document, PANELS = [{ id: 'block-inspector', mount: mountBlockInspector }];
const later = () => new Promise((done) => { setTimeout(done, 5); });

/** The author with Layout open on the first paragraph. @param {any} t @param {keyof typeof WAYS} where
 * @param {(t: any, panels: any) => Promise<any>} [open] */
async function layout(t, where, open = WAYS[where]) {
  const me = await open(t, PANELS), { editor } = me;
  const span = () => /** @type {HTMLInputElement} */ (
    doc.querySelector('[data-slot=agility-place-inspector] [name=colSpan]'));
  const press = async (/** @type {string} */ label) => {
    /** @type {HTMLElement} */ (doc.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`)).click();
    await quiet();
  };
  editor.focusBlock('p1');
  await quiet();
  await press('Layout');
  assert.equal(span().closest('[hidden]'), null, 'Column span is in sight');
  return { ...me, span, press,
    async write(/** @type {string} */ value) {
      span().focus();
      span().dispatchEvent(new view.InputEvent('beforeinput', { bubbles: true, cancelable: true }));
      span().value = value;
      span().dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
    },
    async leave() { span().blur(); await quiet(); },
    at: () => String(editor.section.layout.frames.wide.places.p1.area),
  };
}

for (const where of /** @type {(keyof typeof WAYS)[]} */ (Object.keys(WAYS))) {
  for (const [kind, value] of [['can’t be used', '0'], ['is emptied', ''], ['can be used', '9']]) {
    test(`${where}: leaving asks about a Layout number that ${kind} and isn’t applied`, async (t) => {
      const me = await layout(t, where), was = me.at();
      assert.equal(me.warns(), false, 'nothing is typed yet');
      await me.write(value);
      assert.equal(me.warns(), true, 'while it is typed');
      await me.leave();
      assert.deepEqual([me.span().value, me.at()], [value, was], 'it stands in its field, and not in the page');
      assert.equal(me.warns(), true, 'after the field is left');
    });
  }

  test(`${where}: a Layout number that is applied and saved, typed back or given up asks nothing`, async (t) => {
    const me = await layout(t, where), was = me.span().value, before = me.at();
    await me.write('0');
    await me.write(was);
    await me.leave();
    assert.equal(me.warns(), false, 'typed back');
    await me.write('0');
    await me.key('Escape');
    assert.deepEqual([me.span().value, me.warns()], [was, false], 'given up');
    me.editor.focusBlock('p1');
    await quiet();
    await me.write('9');
    await me.press('Apply layout');
    assert.notEqual(me.at(), before, 'it is in the page');
    assert.equal(me.warns(), true, 'until it is saved');
    await me.settle();
    await later();
    assert.equal(me.warns(), false, 'applied and saved');
  });
}

test('Agility’s own page: Escape in the words beside a number puts the words in, and gives the number up', async (t) => {
  const me = await layout(t, 'Agility’s own page'), was = me.span().value, before = me.at();
  await me.write('0');
  const words = /** @type {any} */ (doc.querySelector(
    '[data-slot=agility-block-inspector] [data-block-type]:not([hidden]) textarea[name=text]'));
  words.focus();
  words.value = 'New words';
  words.dispatchEvent(new view.Event('input', { bubbles: true }));
  await quiet();
  await me.key('Escape');
  assert.deepEqual([me.words().includes('New words'), me.span().value, me.at()], [true, was, before]);
  assert.equal(me.warns(), true, 'until the words are saved');
  await me.settle();
  await later();
  assert.equal(me.warns(), false);
});

test('Agility’s own page: a number that goes without a key or a press is no longer listened for', async (t) => {
  /** @type {Set<unknown>} */ const listening = new Set();
  const { addEventListener: add, removeEventListener: remove } = view;
  view.addEventListener = (/** @type {any[]} */ ...what) => {
    if (what[0] === 'beforeunload') listening.add(what[1]);
    return add.apply(view, /** @type {any} */ (what));
  };
  view.removeEventListener = (/** @type {any[]} */ ...what) => {
    if (what[0] === 'beforeunload') listening.delete(what[1]);
    return remove.apply(view, /** @type {any} */ (what));
  };
  t.after(() => Object.assign(view, { addEventListener: add, removeEventListener: remove }));
  // On a locked page every button in Layout is off, and in an article Layout says the same in both views. So nothing but
  // the number's own mark changes.
  const { sections: [section] } = initialPage(), { wide, compact } = /** @type {any} */ (section.layout.frames);
  Object.assign(section.layout, { article: true });
  wide.places = { h1: { area: [1, 5, 2, 21] }, p1: { area: [2, 5, 3, 21] } };
  compact.places = { h1: { area: [1, 1, 2, 9] }, p1: { area: [2, 1, 3, 9] } };
  const me = await layout(t, 'Agility’s own page', () => own(t, PANELS, /** @type {any} */ ({ section })));
  assert.equal(listening.size, 0);
  await me.write('0');
  await me.leave();
  assert.equal(listening.size, 1, 'while it stands');
  me.editor.readOnly = true;
  await quiet();
  assert.equal(listening.size, 1, 'it stands on a locked page too');
  me.editor.frame = 'compact';
  await quiet();
  assert.notEqual(me.span().value, '0', 'the other view has its own number');
  assert.deepEqual([me.warns(), listening.size], [false, 0]);
});
