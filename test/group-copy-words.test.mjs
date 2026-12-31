import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { article, open, view } from '../test-support/held-article.mjs';

function drag(t, n, { alt = true, release = false, articleOnly = false, y = 140, switchTo, accept } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = article(3);
  page.layout.article = articleOnly;
  page.blocks[2] = { id: 'b2', type: 'columns', columns: [{ blocks: [{ type: 'paragraph', text: 'Child' }] }] };
  const { editor, canvas, hand, node } = open(t, 3, { page, accept });
  editor.select(page.blocks.slice(0, n).map(b => b.id));
  const bar = () => editor.querySelector('[data-slot=agility-said-line] [data-slot=agility-key-note]').textContent;
  const read = () => [editor.section.blocks.length, bar()];
  const before = editor.section, to = { x: 180, y };
  hand.send(node('b0'), 'pointerdown', { x: 150, y: 140 }, { buttons: 1, altKey: alt });
  hand.send(canvas, 'pointermove', to, { buttons: 1, altKey: alt });
  equal(canvas.hasPointerCapture(1), true);
  if (release) editor.dispatchEvent(new view.KeyboardEvent('keyup', { key: 'Alt', bubbles: true }));
  if (switchTo) editor.section = switchTo;
  hand.send(canvas, 'pointerup', to, { altKey: !release });
  t.mock.timers.tick(50); // Flush the bar's live region without waiting.
  const heard = editor.querySelector('[data-slot=agility-said-aloud][role=status]').textContent;
  return { editor, before, read, heard };
}

const title = 'Heading “Title”', words = 'Paragraph “Words of 1”';
for (const [n, what, covered] of [
  [1, 'a block', title],
  [2, '2 blocks', `${title} and ${words}`],
  [3, '3 blocks', `${title}, ${words} and Columns`],
]) test(`Alt-drag of ${what} names the same count at drop, Undo and Redo`, t => {
  const { editor, before, read, heard } = drag(t, n);
  const copied = editor.section, drop = read();
  equal(before.blocks.length, 3);
  if (n === 3) deepEqual(copied.blocks.find(b => b.id === 'b2-copy').columns, before.blocks[2].columns);
  equal(editor.undo(), true);
  const undone = read();
  deepEqual(editor.section, before);
  equal(editor.redo(), true);
  deepEqual(editor.section, copied);
  const warning = `Duplicated ${what} by dragging. Covers ${covered}. Undo takes it back.`;
  deepEqual([drop, heard, undone, read()], [[3 + n, warning], warning,
    [3, `Undid: duplicated ${what} by dragging.`], [3 + n, `Redid: duplicated ${what} by dragging.`]]);
});

test('Alt released before a clear drop still copies the group in its own section', t => {
  const { editor, read, heard } = drag(t, 2, { release: true, y: 440 });
  deepEqual([editor.section.id, read(), heard], ['s1', [5, ''], '']);
  deepEqual(editor.selected, ['b0-copy', 'b1-copy']);
  equal(editor.undo(), true);
  deepEqual(read(), [3, 'Undid: duplicated 2 blocks by dragging.']);
});

test('Alt pressed only at drop leaves a move', t => {
  const { editor, read } = drag(t, 2, { alt: false });
  equal(editor.section.layout.frames.wide.places.b0.area[1], 6);
  equal(editor.undo(), true);
  deepEqual(read(), [3, 'Undid: moved selected blocks.']);
  equal(editor.redo(), true);
  deepEqual(read(), [3, 'Redid: moved selected blocks.']);
});

test('one copy would cover Columns in an article, so neither lands', t => {
  const { editor, before, read, heard } = drag(t, 2, { articleOnly: true, y: 300 });
  deepEqual(editor.section, before);
  deepEqual(read(), [3, 'That would cover Columns.']);
  equal(heard, 'That would cover Columns.');
  equal(editor.undo(), false);
});

test('when an app refuses the batch, the bar names both copies and neither is stored', t => {
  const { editor, before, read, heard } = drag(t, 2, { accept() { throw new Error('No room'); } });
  deepEqual(editor.section, before);
  deepEqual(read(), [3, 'Could not duplicate 2 blocks. No room']);
  equal(heard, 'Could not duplicate 2 blocks. No room');
  equal(editor.undo(), false);
});

test('changing sections during a drag cancels the copy', t => {
  const switchTo = { ...article(2), id: 'other' };
  const { editor, read } = drag(t, 2, { switchTo });
  deepEqual(editor.section, switchTo);
  deepEqual(read(), [2, '']);
  equal(editor.undo(), false);
});
