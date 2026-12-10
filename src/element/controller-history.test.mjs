// The ops batch Undo or Redo makes says so (`history`), so a host can follow what the step added outside the section,
// such as the standalone shell's field list (src/chrome/field-ledger.js). An edit's own batch carries no `history`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { createController } from './controller.js';

test('Undo and Redo mark their ops batch; an edit does not', () => {
  /** @type {any[]} */ const batches = [];
  const ctrl = createController({
    getFrame: () => 'wide', isReadOnly: () => false, onRender: () => {}, onSyncChrome: () => {},
    onSyncSelection: () => {}, onFocusSelected: () => {},
    onEmit: (name, detail) => { if (name === 'ops') batches.push(detail); },
  });
  ctrl.setSection(createM1Page());
  assert.equal(ctrl.apply({ op: 'set-block-binding', id: 'h1', field: 'headline' }, 'Bound to Headline'), true);
  assert.equal(ctrl.undo(), true);
  assert.equal(ctrl.redo(), true);
  assert.deepEqual(batches.map(({ ops, history }) => [ops[0].op, history]),
    [['set-block-binding', undefined], ['clear-block-binding', 'undo'], ['set-block-binding', 'redo']]);
});
