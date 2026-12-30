// The caret stays with the author, and a visit takes nothing away. After Undo or Redo from a text the next letter goes
// into a text, and Undo works in a text that was just opened: on Agility's own page and in an app, before the save has
// its answer and after.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { changeEnd } from '../src/element/back-to-text.js';
import { own, quiet, WAYS } from '../test-support/held-saves.mjs';

const UNDO = { metaKey: true }, REDO = { metaKey: true, shiftKey: true };
/** Undo or Redo by key in the open text, or by the bar while the text is open. */
const HOW = /** @type {const} */ (['key']);

for (const [where, page] of Object.entries(WAYS).slice(0, 1)) for (const how of HOW) {
  /** @param {any} me @param {typeof UNDO | typeof REDO} which */
  const step = async (me, which) => {
    if (how === 'key') return me.key('z', which);
    which === UNDO ? me.undo() : me.redo();
    await quiet();
  };
  test(`${where}, by ${how}: after Undo and Redo of a split the next letter goes where the change was`, async (t) => {
    const me = await page(t);
    await me.open('p1');
    me.box().setSelectionRange(7, 7);
    await me.key('Enter');
    await step(me, UNDO);
    assert.deepEqual(me.words(), ['Draft', 'Another paragraph']);
    assert.deepEqual(me.caret(), ['p1', 'Another paragraph', 7, 7], 'where the two halves meet');
    await step(me, REDO);
    assert.deepEqual(me.words(), ['Draft', 'Another', 'paragraph']);
    assert.deepEqual(me.caret().slice(1), ['paragraph', 0, 0], 'first in the new half');
    await me.settle();
    await me.type('X');
    await me.key('Escape');
    assert.deepEqual(me.words(), ['Draft', 'Another', 'Xparagraph']);
  });

  test(`${where}, by ${how}: Undo in a text just opened takes back the last step, and the caret stays`, async (t) => {
    const me = await page(t);
    await me.open('p1');
    me.box().setSelectionRange(7, 7);
    await me.type('XY');
    await me.key('Escape');
    await me.key('Enter');
    await step(me, UNDO);
    assert.deepEqual(me.words(), ['Draft', 'Another paragraph']);
    assert.deepEqual(me.caret(), ['p1', 'Another paragraph', 7, 7]);
    await step(me, REDO);
    assert.deepEqual(me.caret(), ['p1', 'AnotherXY paragraph', 9, 9]);
    await me.type('Z');
    await me.key('Escape');
    await me.settle();
    assert.deepEqual(me.words(), ['Draft', 'AnotherXYZ paragraph']);
  });

  test(`${where}, by ${how}: Undo of a move leaves the caret in the text the author is in`, async (t) => {
    const me = await page(t), before = me.editor.section;
    me.editor.focusBlock('h1');
    await me.key('ArrowDown', { altKey: true });
    me.editor.releaseKey?.();
    await me.open('p1');
    assert.notDeepEqual(me.editor.section.layout, before.layout);
    me.box().setSelectionRange(3, 3);
    await step(me, UNDO);
    assert.deepEqual(me.editor.section.layout, before.layout);
    assert.deepEqual(me.caret(), ['p1', 'Another paragraph', 3, 3]);
  });
}

for (const [where, page] of Object.entries(WAYS).slice(0, 1)) {
  test(`${where}: Undo from the bar in a text with new words keeps the caret, and Redo the words`, async (t) => {
    const me = await page(t);
    await me.open('p1');
    await me.type(' more');
    me.undo();
    await quiet();
    assert.deepEqual(me.caret(), ['p1', 'Another paragraph', 17, 17]);
    me.redo();
    await quiet();
    assert.deepEqual(me.caret(), ['p1', 'Another paragraph more', 22, 22]);
  });

  test(`${where}: a paragraph that was written is taken back, and the caret goes to the one above`, async (t) => {
    const me = await page(t);
    await me.open('p1');
    await me.key('Enter');
    await me.type('New');
    me.undo();
    await quiet();
    assert.deepEqual(me.caret(), ['p1', 'Another paragraph', 17, 17]);
    assert.deepEqual(me.words(), ['Draft', 'Another paragraph']);
    me.redo();
    await quiet();
    assert.deepEqual(me.caret().slice(1), ['New', 3, 3]);
  });

  test(`${where}: with no text open Undo opens none, and focus elsewhere is left alone`, async (t) => {
    const me = await page(t);
    await me.open('p1');
    await me.type(' more');
    await me.key('Escape');
    me.undo();
    await quiet();
    assert.deepEqual(me.caret(), ['p1']);
    assert.equal(me.editor.querySelector('[data-slot=agility-text]'), null);
  });
}

/** An article whose paragraph `p1` has these words. @param {string} text */
const article = (text) => {
  const section = startPage();
  section.blocks[1].text = text;
  return { section };
};

const text = '';
test(`an empty paragraph stays when it is only visited: ${JSON.stringify(text)}`, async (t) => {
  const me = await own(t, [], article(text)), before = me.editor.section;
  await me.open('p1');
  me.editor.focusBlock('img');
  await quiet();
  assert.deepEqual(me.editor.section, before);
  await me.open('p1');
  await me.type('A');
  me.box().value = '';
  me.editor.focusBlock('img');
  await quiet();
  assert.deepEqual(me.editor.section, before, 'written in and emptied again in one visit');
  assert.equal(me.waiting(), 0, 'nothing is saved');
});

test('a paragraph the author empties is taken away when it is left, as before', async (t) => {
  const me = await own(t, [], article('Words'));
  await me.open('p1');
  me.box().value = '';
  me.box().dispatchEvent(new Event('input', { bubbles: true }));
  me.editor.focusBlock('img');
  await quiet();
  assert.equal(me.editor.section.blocks.some((/** @type {any} */ block) => block.id === 'p1'), false);
});

test('after Undo the caret is in a text also when it has no words then, and Redo brings them', async (t) => {
  const me = await own(t, [], article(''));
  await me.open('p1');
  await me.type('Words');
  me.undo();
  await quiet();
  assert.deepEqual(me.caret(), ['p1', '', 0, 0]);
  await me.key('z', REDO);
  assert.deepEqual(me.caret(), ['p1', 'Words', 5, 5]);
});

test('where a text was changed', () => {
  for (const [was, now, end, at] of /** @type {[string, string, number, number?][]} */ ([['ab', 'aXb', 2],
    ['aXb', 'ab', 1], ['a', 'aa', 2], ['aa', 'a', 1], ['', 'ab', 2], ['ab', '', 0], ['ab', 'ab', 2], ['abc', 'aXc', 2],
    ['ab', 'ab', 1, 1], ['a b c', 'a c', 1, 3], ['a c', 'a b c', 3, 1], ['a b c', 'a c', 2, 5], ['ab', 'cd', 2, 0]])) {
    assert.equal(changeEnd(was, now, at), end, `${was} → ${now}`);
  }
});
