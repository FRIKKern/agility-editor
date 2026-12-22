// A new picture may leave its description empty; no other edit may. Every caller goes through this one check: the
// editor, a stored history, the page's own SDK and Core's spelling of the same edit.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromCoreOp, toCoreOp } from '../src/element/core-ops.js';
import { createM1Page } from '../src/model/m1-page.js';
import {
  applyBlockPatch, applySectionOp, decodeHistoryOp, encodeHistoryOp, patchBlockOp,
} from '../src/ops/patch-block.js';
import { OpRefused } from '../src/ops/place.js';

const raw = (id, set) => ({ op: 'patch-block', id, set });

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}

/** The edit gives `set`, its undo the page before, and the redo the edit again. */
function roundTrip(section, op, set) {
  const { section: next, inverse } = applyBlockPatch(section, op);
  const expected = structuredClone(section);
  Object.assign(expected.blocks.find(({ id }) => id === op.id), set);
  assert.deepEqual(next, expected);
  const undo = applyBlockPatch(next, inverse);
  assert.deepEqual(undo.section, section);
  assert.deepEqual(applyBlockPatch(undo.section, undo.inverse).section, next);
}

test('empties a description only in the edit that puts in another picture', () => {
  const start = freeze(createM1Page());
  const { src, alt, caption } = start.blocks[2];
  const swap = { src: '/market.webp', alt: '' };
  // Either order of the two fields, through the general entry too, and one step back brings both.
  roundTrip(start, raw('img', swap), swap);
  roundTrip(start, raw('img', { alt: '', src: '/market.webp' }), swap);
  const { section, inverse } = applySectionOp(start, patchBlockOp(raw('img', swap)));
  assert.equal(section.blocks[2].caption, caption, 'the caption is left alone');
  assert.deepEqual(applySectionOp(section, decodeHistoryOp(JSON.parse(JSON.stringify(encodeHistoryOp(inverse)))))
    .section, start, 'also from a stored history');
  const sent = toCoreOp(raw('img', swap));
  assert.deepEqual(applySectionOp(start, fromCoreOp(JSON.parse(JSON.stringify(sent)))).section, section, 'and Core');
  assert.throws(() => applySectionOp(start, fromCoreOp(toCoreOp(raw('img', { alt: '' })))), OpRefused);
  const image = structuredClone(start);
  image.blocks[2].type = 'image';
  assert.equal(applyBlockPatch(image, raw('img', swap)).section.blocks[2].alt, '');
  // Writing the new words, and taking them back, still works from an empty description.
  roundTrip(section, raw('img', { alt: 'A market' }), { alt: 'A market' });

  const filled = structuredClone(start);
  filled.blocks[2].binding = { field: 'cover' };
  const bare = structuredClone(start);
  delete bare.blocks[2].src;
  const blank = structuredClone(start);
  blank.blocks[2].src = ' ';
  for (const [page, set] of [[start, { alt: '' }], [start, { alt: '', src }], [start, { alt: '', caption: 'New' }],
    [start, { alt: ' ', src: '/market.webp' }], [start, { alt: undefined, src: '/market.webp' }],
    [start, { alt: null, src: '/market.webp' }], [start, { alt: '', src: 'javascript:run()' }],
    [start, { alt: '', src: undefined }], [start, { alt: '', src: '' }], [filled, swap], [bare, swap],
    [blank, swap], [section, { src: '/other.webp', alt: undefined }]]) {
    assert.throws(() => applyBlockPatch(page, raw('img', set)), OpRefused, JSON.stringify(set));
  }
  assert.throws(() => applyBlockPatch(start, raw('a1', { href: '/x', label: '' })), OpRefused);
});
