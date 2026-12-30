import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { createStack } from './stack.js';
import { saidOf, sayTitle } from './step-said.js';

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
