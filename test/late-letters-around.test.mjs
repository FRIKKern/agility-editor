// What else happens while an app takes its time to answer, and the author has written on (late-letters.test.mjs).
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { draw, mouse } from '../test-support/drawn-page.mjs';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const doc = view.document;

/** The author has pressed Enter or Escape in p1, and written on. @param {any} t @param {'Enter' | 'Escape'} key */
async function waits(t, key) {
  const me = await slow(t);
  await me.open('p1');
  await me.type('!');
  await me.key(key);
  await me.type('New');
  return { ...me, enter: key === 'Enter' };
}
const DONE = { Enter: ['Draft', 'Another paragraph!', 'New'], Escape: ['Draft', 'Another paragraph!New'] };

for (const key of /** @type {(keyof typeof DONE)[]} */ (['Enter', 'Escape'])) {
  test(`${key}: the author goes on to something else: the letters are stored, and the focus isn't taken`, async (t) => {
    const me = await waits(t, key), button = doc.createElement('button');
    doc.body.append(button);
    button.focus();
    await me.all();
    deepEqual([me.words(), me.boxes()], [DONE[key], []]);
    ok(doc.activeElement === button);
  });

  test(`${key}: and it is refused: the letters are in an open text, and the author is told`, async (t) => {
    const me = await waits(t, key), button = doc.createElement('button');
    doc.body.append(button);
    button.focus();
    await me.answer();
    me.fail('no');
    await me.answer();
    deepEqual(me.boxes(), [me.enter ? 'New' : 'Another paragraph!New']);
    match(me.said(), /not saved/);
  });

  test(`${key}: one click in another text, and letters there: each goes where it was written`, async (t) => {
    const { getComputedStyle } = view;
    t.after(() => { view.getComputedStyle = getComputedStyle; });
    const me = await waits(t, key), { canvas } = me;
    draw(view, canvas);
    await mouse(view, quiet).click(canvas.querySelector('[data-block-id=h1]').firstElementChild, { x: 220, y: 5 });
    for (const letter of 'ab') { await me.key(letter); await me.type(letter); }
    for (let i = 0; i < 6; i++) { await me.answer(); await later(40); }
    await me.key('Escape');
    for (let i = 0; i < 3; i++) { await me.answer(); await later(40); }
    deepEqual([me.words(), me.boxes()], [['Draftab', ...DONE[key].slice(1)], []]);
  });

  test(`${key}: Undo in the bar takes back what was written last, and Redo brings it again`, async (t) => {
    const me = await waits(t, key);
    me.undo();
    await me.all();
    deepEqual(me.words(), ['Draft', 'Another paragraph!']);
    me.redo();
    await me.all();
    deepEqual(me.words(), DONE[key]);
  });

  test(`${key}: somebody else changes the same text as the app answers: nobody's words go`, async (t) => {
    const me = await waits(t, key), { editor } = me;
    editor.addEventListener('bp-agility:ops', () => {
      editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Theirs' } }, 'Changed');
    }, { once: true });
    await me.answer();
    await me.answer();
    await later();
    equal(me.words()[1], 'Theirs');
    deepEqual(me.boxes(), [me.enter ? 'New' : 'Another paragraph!New']);
    if (!me.enter) match(me.said(), /omebody else changed this text/);
    await me.key('Escape');
    await me.all();
    equal(me.words()[1], 'Theirs', 'the author is asked first');
    if (me.enter) deepEqual(me.words(), ['Draft', 'Theirs', 'New']);
    else deepEqual(me.boxes(), ['Another paragraph!New']);
  });

  test(`${key}: the block goes as the app answers: the letters are kept or named`, async (t) => {
    const me = await waits(t, key), { editor } = me;
    editor.addEventListener('bp-agility:ops', () => {
      editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted');
    }, { once: true });
    await me.all();
    ok(me.boxes()[0]?.endsWith('New') || /Dropped: .*New/.test(me.said()), JSON.stringify([me.boxes(), me.said()]));
  });

  test(`${key}: another page is put in before the answer: what was dropped is named`, async (t) => {
    const me = await waits(t, key), page = me.editor.section;
    page.blocks[1].text = 'Another page';
    me.editor.section = page;
    await later();
    deepEqual([me.words(), me.boxes()], [['Draft', 'Another page'], []]);
    match(me.said(), /not saved: the document was replaced\. Dropped: Another paragraph!\s?New/);
  });

  test(`${key}: an app that never answers: the author is asked before they leave the page`, async (t) => {
    doc.body.replaceChildren(doc.createElement('main'));
    const app = await mountAgilityEditor(/** @type {any} */ (doc.querySelector('main')),
      { section: initialPage().sections[0] });
    t.after(app.destroy);
    const { editor } = app;
    editor.accept = () => new Promise(() => {});
    editor.focusBlock('p1');
    const press = (/** @type {string} */ name) => doc.activeElement?.dispatchEvent(
      new view.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    press('Enter');
    const type = (/** @type {string} */ letters) => {
      const box = /** @type {HTMLTextAreaElement} */ (doc.activeElement);
      equal(box.readOnly, false);
      box.setRangeText(letters, box.selectionStart, box.selectionEnd, 'end');
      box.dispatchEvent(new view.Event('input', { bubbles: true }));
    };
    type('!');
    press(key);
    await later();
    type('New');
    equal(app.unsaved, true);
    await later(60);
    editor.refreshValues();
    equal(app.unsaved, true);
    equal(/** @type {any} */ (doc.activeElement).value, `Another paragraph!${key === 'Enter' ? '\n' : ''}New`);
  });
}

test('the words over the new line can’t be changed while they are on their way', async (t) => {
  const me = await waits(t, 'Enter'), box = me.box(), line = 'Another paragraph!\n'.length;
  box.setSelectionRange(2, 5);
  await me.key('x');
  equal(box.selectionStart, line, 'a key writes on the new line');
  match(me.said(), /did nothing to the words above/);
  await me.key('Backspace');
  match(me.said(), /that key did nothing/);
  // A keyboard on a phone can change them all the same.
  box.setRangeText('Z', 2, 5, 'end');
  box.dispatchEvent(new view.Event('input', { bubbles: true }));
  equal(box.value, 'Another paragraph!\nZNew');
  await me.answer();
  deepEqual([me.words()[1], me.boxes()], ['Another paragraph!', ['ZNew']]);
  doesNotMatch(me.said(), /omebody else/);
});

test('whatever takes words that are on their way, they and all that was marked are put back, and it is said',
  async (t) => {
    // Delete, Backspace, a cut from the menu, across both lines, all of it, and a word that is written over.
    for (const [from, to, letters] of /** @type {[number, number, string][]} */ ([[2, 3, ''], [18, 19, ''], [2, 5, ''],
      [2, 21, ''], [0, 22, ''], [2, 21, 'Z']])) {
      const me = await waits(t, 'Enter'), box = me.box();
      doesNotMatch(me.said(), /did nothing/);
      box.setRangeText(letters, from, to, 'end');
      box.dispatchEvent(new view.Event('input', { bubbles: true }));
      equal(box.value, `Another paragraph!\n${letters}New`);
      match(me.said(), /did nothing to the words above/);
    }
    const me = await waits(t, 'Enter'), box = me.box();
    box.setSelectionRange(2, box.value.length);
    await me.press('Z');
    equal(box.value, 'Another paragraph!\nNewZ', 'a letter goes after what was marked');
  });

for (const key of /** @type {(keyof typeof DONE)[]} */ (['Enter', 'Escape'])) {
  test(`${key}: a click in what is written meanwhile: the next letters go there`, async (t) => {
    const { getComputedStyle } = view;
    t.after(() => { view.getComputedStyle = getComputedStyle; });
    for (const well of [true, false]) {
      const me = await waits(t, key), box = me.box(), at = box.value.length - 2;
      draw(view, me.canvas);
      await mouse(view, quiet).click(box, { x: 200, y: 225 });
      ok(me.box() === box, 'the author is still in the text');
      box.setSelectionRange(at, at);
      await me.press('X');
      if (!well) me.fail('no');
      await me.answer();
      me.fail('');
      await later(40);
      await me.press('Z');
      equal(me.box().value, `${well && me.enter ? '' : `Another paragraph!${me.enter ? '\n' : ''}`}NXZew`);
      await me.key('Escape');
      await me.all(40);
      deepEqual([me.words()[0], me.boxes()], ['Draft', []]);
    }
  });

  test(`${key}: a letter is composed as the app answers, and the author goes to a field outside`, async (t) => {
    const me = await waits(t, key), box = me.box(), field = doc.createElement('input');
    doc.body.append(field);
    me.event('compositionstart');
    await me.type('é');
    await me.answer();
    me.event('compositionend');
    field.focus();
    await later();
    ok(doc.activeElement === field);
    await me.all();
    ok(doc.activeElement === field && !box.isConnected);
    deepEqual([me.words(), me.boxes()], [DONE[key].map((at) => at.replace('New', 'Newé')), []]);
  });
}

test('Escape, and a click in the text again before the answer: it stays open', async (t) => {
  const { getComputedStyle } = view;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  const me = await slow(t);
  await me.open('p1');
  await me.type('!');
  await me.key('Escape');
  draw(view, me.canvas);
  await mouse(view, quiet).click(me.box(), { x: 200, y: 205 });
  me.box().setSelectionRange(7, 7);
  await me.all();
  deepEqual([me.texts()[1], me.caret()], ['Another paragraph!', ['p1', 'Another paragraph!', 7, 7]]);
});
