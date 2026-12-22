// What Check page says about a block filled from a field: it reads the field's words and picture, not those the block
// had before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asShown } from '../src/chrome/filled-block.js';
import { cleanHeadline, goneFields } from '../src/chrome/proof-headline.js';
import { unseenImages } from '../src/chrome/image-probe.js';
import { proofIssueList } from '../src/core/proof-issues.js';

const FIELDS = [{ name: 'a', title: 'A' }];
const TITLE = { id: 'x', type: 'heading', level: 1, heading: 'Before', binding: { field: 'a' } };

test('a filled block reads as the canvas shows it', () => {
  const own = { id: 'y', type: 'heading', level: 1, heading: 'Its own' };
  const words = (/** @type {object} */ values) => asShown([own, TITLE], values, FIELDS).map(({ heading }) => heading);
  assert.deepEqual(words({ a: 'Now' }), ['Its own', 'Now']);
  assert.deepEqual(words({}), ['Its own', '[A: no value yet]']);
});

test('the headline of a clean check counts a filled title as one readers get', () => {
  assert.equal(cleanHeadline([TITLE], FIELDS, 0, 0, { a: 'Now' }), 'Clean on Web');
  assert.equal(cleanHeadline([TITLE], FIELDS, 0, 0, {}), 'Clean on Web, with gaps', 'an empty one is still missed');
  assert.deepEqual(goneFields([TITLE], [], { a: 'Now' }), []);
  assert.deepEqual(goneFields([TITLE], [], {}), ['a']);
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
