// A filled block as the author sees it (src/chrome/filled-block.js), and what a blocked check calls it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asLinked, asShown, seenBlock } from '../src/chrome/filled-block.js';
import { proofIssueList } from '../src/core/proof-issues.js';

test('one answer to which words the author sees in a block', () => {
  const own = { id: 'x', type: 'heading', level: 1, heading: 'Before' };
  const filled = { ...own, binding: { field: 'a' } }, fields = [{ name: 'a', title: 'A' }];
  assert.equal(seenBlock(own), own);
  assert.equal(seenBlock(filled, {}), null);
  assert.equal(seenBlock(filled, { a: 'Now' }).heading, 'Now');
  assert.deepEqual(asShown([own, filled], { a: 'Now' }, fields).map(({ heading }) => heading), ['Before', 'Now']);
  assert.deepEqual(asShown([filled], {}, fields).map(({ heading }) => heading), ['[A: no value yet]']);
  assert.deepEqual(asLinked([filled], {}).map(({ heading }) => heading), ['']);
  // A binding whose path is unsafe fills nothing, on every surface: the block's words are the ones shown.
  const loose = { ...own, binding: { field: '__proto__' } };
  assert.equal(seenBlock(loose, {}), loose);
});

test('a blocked check names a filled block by its field’s words', () => {
  const blocks = [{ id: 'x', type: 'heading', level: 3, heading: 'Before', binding: { field: 'a' } }];
  const laws = [{ id: 'skipped-heading-level', status: 'fail', measured: 1, threshold: 0 }];
  const found = [{ law: 'skipped-heading-level', blockId: 'x', widths: [], level: 3, previous: 1 }];
  const fields = [{ name: 'a', title: 'A' }];
  const [row] = proofIssueList(laws, found, asShown(blocks, { a: 'Now' }, fields), fields);
  assert.match(row.text, /“Now”/);
  assert.equal(row.name, 'Now');
});
