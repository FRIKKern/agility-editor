// Undo and Redo as they stand on Agility's own page: in the row at the top, moved there out of the editor's own bar
// (../src/chrome/standalone-header.js). A press on them does its work with a text open, while a save is on its way,
// after one that failed, and after Reset; while the page is locked it does nothing. Without a browser. In Chrome the
// same buttons are pressed by scripts/dev-bar-undo-reach (after a failed save, and on a locked page),
// scripts/text-owner.mjs, scripts/dev-writing-edges and scripts/dev-reset-undo.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { view } from '../test-support/held-saves.mjs';
import { ownPage } from '../test-support/own-page.mjs';

/** @param {any} t */
async function open(t) {
  const p = await ownPage(t, undefined, {}, { sheet: true, header: true });
  /** What the button in the row says it does, or 'off'. @param {'Undo' | 'Redo'} side */
  const says = (side) => {
    const button = p.bar(side);
    ok(button.closest('.top nav') && !button.closest('[data-slot=agility-bar]'), `${side} stands in the row`);
    return button.hasAttribute('data-disabled') ? 'off' : button.title;
  };
  const [, was] = p.words();
  return { ...p, was, says, text: () => p.words()[1], kept: () => p.stored()[1] };
}

test('with a text open Undo takes back what was written there, and Redo brings it', async (t) => {
  const p = await open(t);
  await p.write('p1', ' more', '');
  equal(p.says('Undo'), 'Undo: what you wrote');
  const down = new view.MouseEvent('mousedown', { bubbles: true, cancelable: true });
  p.bar('Undo').dispatchEvent(down);
  p.bar('Undo').click();
  await p.s.settle();
  // A browser takes the focus at mousedown, unless that is prevented.
  ok(down.defaultPrevented && p.at().matches('[data-slot=agility-text]'), 'the cursor stays in the text');
  deepEqual([p.text(), p.kept(), p.says('Undo')], [p.was, p.was, 'off']);
  await p.pressBar('Redo');
  await p.s.settle();
  deepEqual([p.text(), p.kept()], [`${p.was} more`, `${p.was} more`]);
});

test('while a save is on its way both work at once, and the last word is what is stored', async (t) => {
  const p = await open(t);
  await p.write('p1', ' more');
  equal(p.s.waiting(), 1, 'the save waits for its answer');
  await p.pressBar('Undo');
  deepEqual([p.text(), p.s.waiting() > 0], [p.was, true]);
  await p.pressBar('Redo');
  equal(p.text(), `${p.was} more`);
  await p.pressBar('Undo');
  await p.s.settle();
  deepEqual([p.text(), p.kept(), p.asks()], [p.was, p.was, false]);
});

test('after a save that failed both work, and the next save stores what the page shows', async (t) => {
  const p = await open(t);
  await p.write('p1', ' one');
  await p.s.settle();
  await p.write('p1', ' two');
  await p.s.answer('no');
  deepEqual([p.text(), p.kept()], [`${p.was} one two`, `${p.was} one`]);
  ok(/not saved/.test(p.line()), p.line());
  await p.pressBar('Undo');
  equal(p.text(), `${p.was} one`);
  await p.pressBar('Redo');
  equal(p.text(), `${p.was} one two`);
  await p.s.settle();
  deepEqual([p.text(), p.kept(), p.asks()], [`${p.was} one two`, `${p.was} one two`, false]);
});

test('while the page is locked both are off, and a press takes and brings nothing', async (t) => {
  const p = await open(t);
  await p.write('p1', ' one');
  await p.s.settle();
  await p.write('p1', ' two');
  await p.s.settle();
  await p.pressBar('Undo');
  await p.s.settle();
  p.editor.readOnly = true;
  await p.s.settle();
  for (const side of /** @type {const} */ (['Undo', 'Redo'])) {
    equal(p.says(side), 'off');
    await p.pressBar(side);
    await p.s.settle();
    deepEqual([p.text(), p.kept()], [`${p.was} one`, `${p.was} one`], side);
  }
  p.editor.readOnly = false;
  await p.s.settle();
  await p.pressBar('Redo');
  await p.s.settle();
  equal(p.text(), `${p.was} one two`, 'and afterwards they work again');
});

test('after Reset Undo brings the page back, and Redo resets it again', async (t) => {
  const p = await open(t);
  await p.write('p1', ' more');
  await p.s.settle();
  await p.reset();
  await p.s.settle();
  deepEqual([p.text(), p.says('Undo')], [p.was, 'Undo: reset']);
  await p.pressBar('Undo');
  await p.s.settle();
  deepEqual([p.text(), p.kept(), p.says('Redo')], [`${p.was} more`, `${p.was} more`, 'Redo: reset']);
  await p.pressBar('Redo');
  await p.s.settle();
  deepEqual([p.text(), p.kept()], [p.was, p.was]);
});
