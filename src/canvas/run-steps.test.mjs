// Steps made together give the page the same steps give one by one.
import { deepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { columnsPage } from '../../test-support/columns-page.mjs';
import { applyInsertAfter } from '../ops/insert-after.js';
import { applyMoveBlock } from '../ops/move-block.js';
import { applyOp } from '../ops/place.js';
import { runSteps } from '../ops/run-steps.js';
import { dropRows, stepRows } from './row-flow.js';

const one = { 'move-block': applyMoveBlock, 'insert-after': applyInsertAfter };
const each = (/** @type {any} */ page, /** @type {any[]} */ ops) =>
  ops.reduce((now, op) => (one[op.op] ?? applyOp)(now, op).section, page);

test('every step past a row, of one block and of several, and with copies among them', () => {
  let most = 0;
  for (const n of [2, 3, 4]) for (const ids of [['quote'], ['quote', 'button'], ['c1p'], ['title']]) {
    const page = columnsPage(n), start = structuredClone(page);
    const plans = ['wide', 'compact'].flatMap((frame) => [stepRows(page, ids, -1, frame), stepRows(page, ids, 1, frame),
      dropRows(page, ids, [4, 5, 5, 21], 3.4, frame)]);
    for (const plan of plans) {
      if (!plan) continue;
      const copy = { op: 'insert-after', section: 's', afterId: 'title', block: { id: 'new', type: 'divider' } };
      for (const ops of [plan.ops, [...plan.ops, copy, { op: 'move-block', section: 's', id: 'new', to: 0 }]]) {
        deepEqual(runSteps(page, ops), each(page, ops));
        most = Math.max(most, ops.filter(({ op }) => op === 'move-block').length);
      }
    }
    deepEqual(page, start);
  }
  ok(most > 2, `${most} moves in the order at once`);
});
