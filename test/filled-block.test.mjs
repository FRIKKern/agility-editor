// A filled block as the author sees it (src/chrome/filled-block.js), and what a blocked check calls it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asLinked, asShown, seenBlock, selectedBlock } from '../src/chrome/filled-block.js';
import { unseenImages } from '../src/chrome/image-probe.js';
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

test('Check page looks at the picture a field holds, not the one the block had before', async () => {
  const picture = (/** @type {string} */ src) => ({ src, alt: 'The pier' });
  const block = { id: 'x', type: 'figure', alt: 'Before', src: 'https://example.org/before.png',
    binding: { field: 'a' } };
  const section = { id: 's', type: 'section', blocks: [block] }, fields = [{ name: 'a', title: 'A' }];
  const view = /** @type {any} */ ({ Image: class { set src(_) { throw new Error('nothing to load here'); } } });
  const found = await unseenImages(view, section, fields, 1, { a: picture('http://example.org/now.png') });
  assert.deepEqual(found.map(({ blockId }) => blockId), ['x'], 'an http:// address readers won’t see');
  assert.deepEqual(await unseenImages(view, section, fields, 1, {}), [], 'no picture yet: nothing to look at');
});

test('formatted words on the page move to a formatted field only', () => {
  const fields = [{ name: 'a', title: 'A', type: /** @type {const} */ ('portableDoc') }];
  const block = { id: 'x', type: 'paragraph', text: 'Before', binding: { field: 'a' } };
  assert.deepEqual(selectedBlock({ section: { blocks: [block] }, selected: ['x'] }, fields).compatibleTypes,
    ['portableDoc']);
});
