import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { createStack } from './stack.js';
import { saidOf, sayTitle } from './step-said.js';

test('Undo and Redo say what they would do, in the present tense, naming the block as the step did', () => {
  equal(saidOf('undo', 'Edited Heading “Harbour notes”'), 'Undo: edit to Heading “Harbour notes”');
  equal(saidOf('redo', 'Edited Heading “Harbour notes”'), 'Redo: edit to Heading “Harbour notes”');
  equal(saidOf('undo', 'Deleted Paragraph “Shapes snap…”'), 'Undo: delete Paragraph “Shapes snap…”');
  equal(saidOf('undo', 'Moved Heading “Welcome” by keyboard'), 'Undo: move Heading “Welcome” by keyboard');
  equal(saidOf('redo', 'Resized Image “Triangle”'), 'Redo: resize Image “Triangle”');
  equal(saidOf('undo', 'Moved selected blocks'), 'Undo: move selected blocks');
  equal(saidOf('undo', 'Edited a field'), 'Undo: edit a field');
  equal(saidOf('undo', 'Filled from Title'), 'Undo: fill from Title');
  equal(saidOf('redo', 'Stopped filling from Title'), 'Redo: stop filling from Title');
  equal(saidOf('undo', 'Bound to Title'), 'Undo: bind to Title', 'a step saved before the rename');
  equal(saidOf('undo', 'Edit'), 'Undo: edit', 'a step a host gave no label');
});

test('a label of another shape is said as it is, and no label is the plain verb', () => {
  equal(saidOf('undo', 'copy-agent'), 'Undo: copy-agent');
  equal(saidOf('undo', ''), 'Undo');
  equal(saidOf('redo', '   '), 'Redo');
});

test('a history title reads the same as its step said', () => {
  const stack = createStack({ apply: (section) => ({ section, inverse: { op: 'noop' } }) });
  equal(sayTitle(stack.title('undo')), 'Undo');
  stack.gesture({}, 'Deleted Paragraph “Note”', [{ op: 'noop' }]);
  equal(sayTitle(stack.title('undo')), 'Undo: delete Paragraph “Note”');
  stack.undo({});
  equal(sayTitle(stack.title('redo')), 'Redo: delete Paragraph “Note”');
  equal(sayTitle('Redo'), 'Redo');
});
