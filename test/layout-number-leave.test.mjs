// A number typed in Layout that isn't in the page yet is the author's: leaving asks, valid or not, also when the field is
// left, on Agility's own page and in an app (docs/TEXT-OWNER.md, rule 5). One that is in the page and saved asks nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { quiet, view, WAYS } from '../test-support/held-saves.mjs';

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
