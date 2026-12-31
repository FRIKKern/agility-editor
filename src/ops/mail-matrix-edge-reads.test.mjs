// Edges of the matrix's own-data reads: an own item or key whose value is undefined reads as undefined, apart from
// a key with no descriptor, and an empty list met again through the memo reads no level below itself.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, reader } from './mail-matrix-read.js';
import { evaluateMailMatrix } from './mail-matrix.js';

const keysOf = (findings) => findings.map(({ client, code, path }) => `${client} ${code} ${path}`);

test('an own undefined feature is one unknown feature, and the items after it still count', () => {
  const result = evaluateMailMatrix({ features: [undefined, 'rounded-borders'] });
  assert.deepEqual(keysOf(result.blockers), ['all mail-feature features[0]', 'all mail-html html']);
  assert.deepEqual(keysOf(result.warnings), ['outlook-desktop mail-feature-degraded features[1]']);
});

test('an own undefined block is one block without an ID, and the blocks after it still count', () => {
  const result = evaluateMailMatrix({ blocks: [undefined, { id: 'a', features: ['rounded-borders'] }] });
  assert.deepEqual(keysOf(result.blockers), ['all mail-block-id blocks[0]', 'all mail-html html']);
  assert.deepEqual(keysOf(result.warnings), ['outlook-desktop mail-feature-degraded blocks[1].features[0]']);
  assert.equal(result.warnings[0].blockId, 'a');
});

test('an own undefined key reads as the key left out', () => {
  const plain = evaluateMailMatrix({ blocks: [{ id: 'a' }] });
  assert.deepEqual(evaluateMailMatrix({ surface: undefined, features: undefined, html: undefined,
    blocks: [{ id: 'a', features: undefined }] }), plain);
});

/** Whether reading `value` as a list at `depth` stops this reader's call. */
function stops(read, value, depth) {
  try {
    read.list(value, depth);
    return false;
  } catch (error) {
    if (!read.stopped(error)) throw error;
    return true;
  }
}

test('an empty list reads no level below itself, fresh or through the memo', () => {
  const read = reader(), empty = [];
  assert.equal(stops(read, empty, DEPTH), false);
  assert.equal(stops(read, empty, DEPTH), false);
  // A list with items reads one level below itself, fresh or met again.
  assert.equal(stops(reader(), ['custom-fonts'], DEPTH), true);
  const again = reader(), items = ['custom-fonts'];
  assert.equal(stops(again, items, DEPTH - 1), false);
  assert.equal(stops(again, items, DEPTH), true);
  // A list with a gap describes no item, so it too reads no level below itself.
  const gappy = reader(), holes = new Array(2);
  assert.equal(stops(gappy, holes, DEPTH), false);
  assert.equal(stops(gappy, holes, DEPTH), false);
});
