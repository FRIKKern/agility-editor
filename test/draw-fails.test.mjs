// The page can't be drawn after a step, on Agility's own page and in an app: the step is saved, the author is told, and
// nothing they can't see is deleted. (test-support/text-owner-told.mjs has the same in a browser.)
import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { fieldChange, pageOfTexts } from '../test-support/every-kind-of-text.mjs';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const STALE = 'Something went wrong. What you see here may be out of date.';
const LAST = 'Another paragraph';

/** How many more drawings fail. Only the blocks of a page being drawn count, not what the bar makes. */
let fails = 0;
const doc = /** @type {any} */ (view.document), make = doc.createElement;
doc.createElement = /** @this {any} */ function (/** @type {string} */ name, /** @type {any[]} */ ...rest) {
  if (fails && name === 'div' && /renderCanvas/.test(new Error().stack ?? '')) {
    fails--;
    throw new Error('not drawn');
  }
  return make.call(this, name, ...rest);
};
/** @type {any[]} */ const reported = [];
Object.defineProperty(globalThis, 'reportError', { configurable: true,
  value: (/** @type {any} */ error) => reported.push(error.message) });
beforeEach(() => { reported.length = fails = 0; });
afterEach(() => { fails = 0; });

/** What the author sees of it in the bar. @param {any} editor */
function told(editor) {
  const note = editor.querySelector('[data-slot="agility-stale-note"]');
  return note && !note.closest('[hidden]') ? note.textContent : '';
}
const keySaid = (/** @type {any} */ editor) => editor.querySelector('[data-slot="agility-key-note"]').textContent;

for (const [way, mount] of Object.entries(WAYS)) {
  test(`${way}: a text closed with Escape is saved, and the author is told until the next drawing`, async (t) => {
    const me = await mount(t);
    await me.open('p1');
    await me.type(' mine');
    fails = 1;
    await me.key('Escape');
    assert.deepEqual(reported, ['not drawn']);
    assert.equal(me.waiting(), 1, 'a save is on its way');
    assert.equal(told(me.editor), STALE);
    await me.settle();
    assert.deepEqual(me.words(), ['Draft', `${LAST} mine`]);
    assert.deepEqual(me.stored(), me.editor.section);
    assert.equal(told(me.editor), STALE, 'it is still true');
    await me.open('h1');
    await me.type('!');
    await me.key('Escape');
    assert.equal(told(me.editor), '');
    await me.settle();
    assert.deepEqual(me.words(), ['Draft!', `${LAST} mine`]);
    assert.deepEqual(me.stored(), me.editor.section);
    assert.equal(me.warns(), false);
  });

  test(`${way}: Undo is saved too`, async (t) => {
    const me = await mount(t);
    await me.open('p1');
    await me.type(' mine');
    await me.key('Escape');
    await me.settle();
    fails = 1;
    me.undo();
    await quiet();
    assert.deepEqual(reported, ['not drawn']);
    assert.equal(told(me.editor), STALE);
    assert.equal(me.waiting(), 1);
    await me.settle();
    assert.deepEqual(me.words(), ['Draft', LAST]);
    assert.deepEqual(me.stored(), me.editor.section);
  });

  test(`${way}: Enter at the end goes on below, and the next letter is kept`, async (t) => {
    const me = await mount(t);
    await me.open('p1');
    await me.type('!');
    fails = 1;
    await me.key('Enter');
    assert.deepEqual(reported, ['not drawn']);
    await me.type('x');
    await me.key('Delete');
    await me.key('Escape');
    await me.settle();
    assert.deepEqual(me.words(), ['Draft', `${LAST}!`, 'x']);
    assert.deepEqual(me.stored(), me.editor.section);
  });

  test(`${way}: Enter in the middle, a letter and Delete take no block the author can’t see`, async (t) => {
    const me = await mount(t), { editor } = me, split = ['Draft', 'Another', 'paragraph'];
    await me.open('p1');
    me.box().setSelectionRange(7, 7);
    fails = 1;
    await me.key('Enter');
    assert.deepEqual(reported, ['not drawn']);
    assert.deepEqual(me.words(), split);
    const [unseen] = editor.selected;
    assert.equal(editor.querySelector(`[data-block-id="${unseen}"]`), null, 'the chosen block is not on the screen');
    await me.type('x');
    await me.key('Delete');
    assert.deepEqual(me.words(), split);
    const canvas = editor.querySelector('[data-slot="agility-canvas"]');
    canvas.focus();
    await me.key('Delete');
    assert.deepEqual(me.words(), split, 'with the focus on the page itself');
    assert.match(keySaid(editor), /can’t be seen.*wasn’t deleted/);
    editor.deleteBlock(true);
    assert.deepEqual(me.words(), split, 'from the panel');
    editor.refreshValues();
    assert.equal(told(editor), '');
    editor.deleteBlock(true);
    await me.settle();
    assert.deepEqual(me.words(), ['Draft', 'Another'], 'once it is seen');
    assert.deepEqual(me.stored(), editor.section);
  });
}

test('Agility’s own page: a save that fails is said beside it', async (t) => {
  const me = await own(t);
  await me.open('p1');
  await me.type(' mine');
  fails = 1;
  await me.key('Escape');
  me.fail('refused');
  await me.settle();
  const error = doc.querySelector('#draft-error');
  assert.match(error.textContent, /not saved/);
  assert.equal(error.closest('[hidden]'), null);
  assert.equal(told(me.editor), STALE);
});

test('Agility’s own page: a field’s new value is kept and saved though nothing can be drawn', async (t) => {
  const me = await own(t, [], pageOfTexts()), { editor } = me;
  fails = Infinity;
  assert.equal(editor.apply(fieldChange(editor, 'Other'), 'Edited a field'), true);
  assert.equal(editor.values.ingress, 'Other');
  assert.equal(me.waiting(), 1);
  assert.equal(told(editor), STALE);
  editor.fields = [{ ...editor.fields[0], title: 'Lead' }];
  assert.equal(editor.fields[0].title, 'Lead');
  await me.settle();
  assert.equal(doc.querySelector('#draft-error').textContent, '');
  assert.equal(editor.values.ingress, 'Other');
});
