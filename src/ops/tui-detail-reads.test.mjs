import assert from 'node:assert/strict';
import test from 'node:test';
import { detailRows, paneDetail, paneLabel } from './tui-detail.js';

const rows = (node, cols = 40) => [...detailRows(node, cols)];

test('a deep key no reading needs never overflows the stack', () => {
  let extra = {};
  for (let i = 0; i < 50000; i++) extra = { extra };
  assert.equal(paneLabel({ title: 'Kept', block: { extra } }), 'Kept');
  const node = { block: { type: 'callout', title: 'Look', text: 'Body', extra } };
  assert.deepEqual([paneLabel(node), paneDetail(node), rows(node)], ['Body', ['Look'], ['▌', '▌ Look']]);
});
