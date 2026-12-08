import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readingOrder, validateSection } from '../model/place.js';
import { applyMoveBlock } from './move-block.js';
import { OpRefused } from './place.js';

/** @type {import('../model/types.js').Section} */
const section = {
  type: 'section', id: 's1', _rev: '7',
  blocks: [
    { id: 'a', type: 'heading', heading: 'Reading order' },
    { id: 'b', type: 'figure', alt: 'Portrait' },
    { id: 'c', type: 'legacy', notes: { status: 'draft' } },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 12, ref: true, places: { a: { area: [1, 1, 2, 3] } } },
      compact: { cols: 8, places: { b: { area: [2, 2, 3, 4], z: 1, focal: [0.3, 0.4] } } },
    },
    relations: [{ rel: 'lead', block: 'a' }, { rel: 'align', blocks: ['a', 'b'], edge: 'left' }],
  },
};

test('moves to a final index in either direction and round-trips without changing layout or block data', () => {
  const before = structuredClone(section);
  Object.freeze(before);
  Object.freeze(before.blocks);
  const cases = [
    { id: 'a', to: 2, order: ['b', 'c', 'a'], from: 0, target: { section: before.id } },
    { id: 'c', to: 0, order: ['c', 'a', 'b'], from: 2, target: {} },
    { id: 'b', to: 1, order: ['a', 'b', 'c'], from: 1, target: {} },
  ];
  for (const { id, to, order, from, target } of cases) {
    const op = { op: 'move-block', ...target, id, to };
    const { section: after, inverse } = applyMoveBlock(before, op);
    assert.notEqual(after.blocks, before.blocks);
    assert.deepEqual(readingOrder(after), order);
    assert.deepEqual(after.blocks, order.map((id) => before.blocks.find((block) => block.id === id)));
    assert.equal(after.layout, before.layout);
    assert.deepEqual(validateSection(after), []);
    assert.deepEqual(inverse, { op: 'move-block', ...target, id, to: from });

    const restored = applyMoveBlock(after, structuredClone(inverse));
    assert.deepEqual(restored.section, before);
    assert.deepEqual(validateSection(restored.section), []);
    assert.deepEqual(restored.inverse, op);
  }
  assert.deepEqual(before, section);
});

test('refuses invalid move requests before changing the section', () => {
  const before = structuredClone(section);
  const op = { op: 'move-block', id: 'a', to: 1 };
  const rejected = (candidate, code) =>
    assert.throws(() => applyMoveBlock(before, candidate), { name: OpRefused.name, code });
  rejected(null, 'op');
  rejected({ ...op, op: 'place' }, 'op');
  for (const section of ['other', null, 1]) rejected({ ...op, section }, 'section');
  for (const id of ['', ' ', 1, undefined]) rejected({ ...op, id }, 'id');
  rejected({ ...op, id: 'missing' }, 'block');
  for (const to of [-1, 3, 1.5, '1', NaN, Infinity, undefined]) rejected({ ...op, to }, 'to');
  assert.deepEqual(before, section);
});

test('refuses malformed sections, ambiguous ids, and seam 1 faults', () => {
  const op = { op: 'move-block', id: 'a', to: 0 };
  for (const input of [null, {}, { ...section, id: '' }, { ...section, blocks: {} }]) {
    assert.throws(() => applyMoveBlock(input, op), { name: OpRefused.name, code: 'section' });
  }
  for (const blocks of [[null], [{ type: 'paragraph' }]]) {
    assert.throws(() => applyMoveBlock({ ...section, blocks }, op), { name: OpRefused.name, code: 'blocks' });
  }
  assert.throws(() => applyMoveBlock({ ...section, blocks: [] }, op), { name: OpRefused.name, code: 'to' });
  const duplicate = { ...section, blocks: [section.blocks[0], ...section.blocks] };
  assert.throws(() => applyMoveBlock(duplicate, op), { name: OpRefused.name, code: 'block' });
  const invalid = { ...section, layout: { ...section.layout, relations: [{ rel: 'lead', block: 'missing' }] } };
  assert.throws(() => applyMoveBlock(invalid, op), { name: OpRefused.name, code: 'invalid',
    findings: validateSection(invalid) });
});
