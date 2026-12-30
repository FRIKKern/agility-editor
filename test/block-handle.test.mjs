// The handle beside a block, for the mouse: when it is there, where, and what a click, Shift and a drag on it do.
// On Agility's own page, without a browser; drawn by a rule (test-support/drawn-page.mjs).
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { draw, LEFT, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

/** @param {any} t */
async function open(t) {
  const { getComputedStyle } = view, me = await own(t), { editor } = me;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  draw(view, canvas);
  const node = (/** @type {string} */ id) => canvas.querySelector(`[data-block-id="${id}"]`);
  const hand = mouse(view, quiet), grip = () => canvas.querySelector('[data-grip]');
  const over = (/** @type {string} */ id, n = 0) => hand.over(node(id).firstElementChild, placeOf(canvas, id, n));
  /** Presses the handle where it stands, and goes on from there. */
  const at = (/** @type {string} */ id) => ({ x: LEFT - 22, y: placeOf(canvas, id, 0).y });
  return { ...me, canvas, node, hand, grip, over, at, by: () => grip()?.parentElement.dataset.blockId };
}

/** The words of a text that was open go in the page by a timer, once the press is over. Waits until they are there, and
 * saved; if they never come, the test says so where it looks at them. @param {any} me @param {string} want in p1 */
async function kept(me, want) {
  for (const end = Date.now() + 5000; me.words()[1] !== want && Date.now() < end;) {
    await new Promise((done) => { setTimeout(done, 1); });
  }
  await me.settle();
}

test('it stands 8 px outside the first word, at its line, with a name and no Tab stop', async (t) => {
  const { grip, over, by } = await open(t);
  ok(!grip());
  await over('p1');
  equal(by(), 'p1');
  const { left, top, width } = grip().style;
  equal(parseFloat(left) + parseFloat(width), LEFT - 8, 'all that can be hit, with its light ground');
  equal(parseFloat(top) + 14, 10, 'the middle of the first line');
  equal(grip().getAttribute('aria-label'), 'Choose Paragraph “Another paragraph”');
  equal(grip().tabIndex, -1);
  equal(grip().title, 'Drag to move. Click to choose.');
});

test('one at a time, away while the author writes, back when the mouse moves', async (t) => {
  const me = await open(t), { canvas, grip, over, by, key, hand } = me;
  await over('h1');
  await over('p1');
  deepEqual([by(), canvas.querySelectorAll('[data-grip]').length], ['p1', 1]);
  await me.open('p1');
  ok(!grip(), 'so does the key that opens a text');
  await over('p1', 1);
  equal(by(), 'p1');
  await key('a');
  ok(!grip(), 'a letter takes it away');
  await over('p1', 1);
  ok(!grip(), 'a page that scrolls under a mouse that stands still doesn’t bring it back');
  await over('p1', 2);
  equal(by(), 'p1');
  hand.send(canvas, 'pointerleave', { x: 0, y: 0 });
  ok(!grip());
});

test('never for a finger or a pen, on a page that can’t be edited, or while a button is down', async (t) => {
  const { editor, grip, over, node, canvas, hand } = await open(t);
  for (const kind of ['touch', 'pen']) {
    await mouse(view, quiet, kind).over(node('p1').firstElementChild, placeOf(canvas, 'p1', 1));
    ok(!grip(), kind);
  }
  hand.send(node('p1'), 'pointermove', { x: 1, y: 1 }, { buttons: 1 });
  ok(!grip());
  await over('p1', 3);
  ok(grip());
  editor.readOnly = true;
  await over('h1');
  ok(!grip());
  editor.readOnly = false;
});

test('a click chooses the block and opens no text, and Shift adds one', async (t) => {
  const { editor, grip, over, hand, at, box, by } = await open(t);
  await over('p1');
  await hand.click(grip(), at('p1'));
  deepEqual([editor.selected, box().dataset.blockId], [['p1'], 'p1']);
  await over('h1');
  await hand.click(grip(), at('h1'), { shiftKey: true });
  deepEqual(editor.selected, ['h1', 'p1']);
  await over('p1', 4);
  equal(by(), 'h1', 'with several chosen it stands by the first');
  // A screen reader presses it without a mouse.
  editor.select([]);
  await over('p1', 5);
  grip().click();
  deepEqual(editor.selected, ['p1']);
});

test('a click with a text open keeps its words, in one step, and chooses the block', async (t) => {
  const me = await open(t), { editor, grip, over, hand, at, box, words } = me;
  for (const id of ['p1', 'h1']) {
    await me.open('p1');
    await me.type('!');
    await over(id, 6);
    await hand.click(grip(), at(id));
    deepEqual([editor.selected, box().localName], [[id], 'div']);
    await kept(me, 'Another paragraph!');
    deepEqual(words(), ['Draft', 'Another paragraph!']);
    me.undo();
    await quiet();
    deepEqual(words(), ['Draft', 'Another paragraph'], 'one step');
    me.box().blur();
    await quiet();
  }
});

for (const id of ['p1', 'h1']) {
  test(`a drag moves the block, and new words in the text that is open (p1, drag ${id}) are kept`, async (t) => {
    const me = await open(t), { editor, canvas, grip, over, hand, at, words } = me;
    const areas = () => JSON.stringify(editor.section.layout.frames.wide.places), before = areas();
    await me.open('p1');
    await me.type('!');
    await over(id, 7);
    const from = at(id), to = { x: from.x + 65, y: from.y };
    await hand.down(grip(), from);
    hand.send(canvas, 'pointermove', { x: from.x + 20, y: from.y }, { buttons: 1 });
    hand.send(canvas, 'pointermove', to, { buttons: 1 });
    await quiet();
    equal(canvas.querySelectorAll('[data-slot=agility-ghost]').length, 1, 'the drag is seen');
    const [picture] = editor.querySelectorAll('[data-held] [data-block-id]');
    deepEqual([picture.dataset.blockId, picture.querySelectorAll('[data-grip], [data-resize]').length], [id, 0],
      'the block is in the hand, without its handles');
    if (id === 'p1') equal(picture.querySelector('textarea').value, 'Another paragraph!', 'and its new words');
    await hand.up(canvas, to);
    // The block has landed, and the words are kept.
    await new Promise((done) => { setTimeout(done, 60); });
    await kept(me, 'Another paragraph!');
    ok(areas() !== before, 'it moved');
    ok(!grip() && !editor.querySelector('[data-held]'), 'nothing is left in the hand');
    deepEqual(words(), ['Draft', 'Another paragraph!']);
    deepEqual(me.stored(), editor.section);
    me.undo();
    await quiet();
    me.undo();
    await quiet();
    deepEqual([words(), areas()], [['Draft', 'Another paragraph'], before], 'two steps, the words and the move');
  });
}
