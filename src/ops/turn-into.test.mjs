import test from 'node:test';
import assert from 'node:assert/strict';
import { OpRefused } from './place.js';
import { applyTurnInto } from './turn-into.js';

/** @typedef {import('./turn-into.js').TurnIntoOp} TurnIntoOp */

/** @type {import('../model/types.js').Section} */
const section = {
  type: 'section', id: 's1', _rev: '7',
  blocks: [
    { id: 'caption', type: 'paragraph', text: 'Before' },
    { id: 'b9', type: 'callout', title: 'Updates', subtitle: 'Details', extras: { note: null },
      binding: { field: 'hero.title', mode: 'text' } },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true, places: { b9: { area: [1, 2, 5, 16], z: 1, focal: [0.4, 0.3] } } },
      compact: { cols: 8 },
    },
    relations: [{ rel: 'lead', block: 'b9' }, { rel: 'align', blocks: ['caption', 'b9'], edge: 'top' }],
  },
};
/** @type {TurnIntoOp} */
const op = {
  op: 'turn-into', id: 'b9', type: 'cards', ifRev: '7',
  map: { title: 'slots.title' }, drops: ['binding', 'extras', 'subtitle'],
};
const turned = { id: 'b9', type: 'cards', slots: { title: 'Updates' } };

test('turn-into changes just the named block while keeping its placement and reading order', () => {
  const input = structuredClone(section);
  const result = applyTurnInto(input, op);
  assert.notStrictEqual(result.section, input);
  assert.deepEqual(result.section, { ...section, blocks: [section.blocks[0], turned] });
  assert.strictEqual(result.section.layout, input.layout);
  assert.deepEqual(input, section);
});

test('an absent or mismatched loss ledger is refused before the section changes', () => {
  const input = structuredClone(section);
  const ledgers = [
    undefined, null, 'binding', [], ['extras', 'subtitle'], ['binding', 'extras', 'wrong'],
    ['subtitle', 'extras', 'binding'], ['binding', 'extras', 'extras', 'subtitle'], ['binding', , 'subtitle'],
  ];
  for (const drops of ledgers) {
    const candidate = /** @type {TurnIntoOp} */ ({ ...op, drops });
    assert.throws(() => applyTurnInto(input, candidate), { name: 'OpRefused', code: 'drops' });
    assert.deepEqual(input, section);
  }
  const missing = { op: op.op, id: 'caption', type: 'quote', map: { text: 'text' }, ifRev: '7' };
  // @ts-expect-error Exercise a wire op that omitted its required ledger.
  assert.throws(() => applyTurnInto(input, missing), { code: 'drops' });
  assert.deepEqual(applyTurnInto(input, { ...missing, drops: [] }).section.blocks[0], {
    id: 'caption', type: 'quote', text: 'Before',
  });
});

test('one inverse restores the complete prior shape, and its inverse redoes the conversion', () => {
  const input = structuredClone(section);
  const done = applyTurnInto(input, op);
  assert.equal(done.inverse.ifRev, '7');
  assert.equal(done.inverse.id, 'b9');
  assert.equal(done.inverse.op, 'replace-block');
  assert.deepEqual(done.inverse.block, input.blocks[1]);
  assert.notStrictEqual(done.inverse.block, input.blocks[1]);
  assert.notStrictEqual(done.inverse.block.extras, input.blocks[1].extras);
  const undone = applyTurnInto(done.section, structuredClone(done.inverse));
  assert.deepEqual(undone.section, input);
  assert.equal(JSON.stringify(undone.section), JSON.stringify(input));
  assert.notStrictEqual(undone.section.blocks[1], done.inverse.block);
  const redone = applyTurnInto(undone.section, structuredClone(undone.inverse));
  assert.deepEqual(redone.section, done.section);
  assert.deepEqual(redone.inverse, done.inverse);
});

test('unknown block IDs, unknown types, and invalid maps have explicit refusals', () => {
  const expect = (code) => ({ name: OpRefused.name, code });
  assert.throws(() => applyTurnInto(section, { ...op, id: 'absent' }), expect('block'));
  assert.throws(() => applyTurnInto(section, { ...op, type: 'absent' }), expect('type'));
  const unknown = { ...section, blocks: [{ id: 'b9', type: 'absent' }] };
  assert.throws(() => applyTurnInto(unknown, op), expect('type'));
  assert.throws(() => applyTurnInto(section, { ...op, map: { title: 'unknown' } }), expect('map'));
  const changedId = { op: /** @type {const} */ ('replace-block'), id: 'b9', block: turned, ifRev: '7' };
  assert.throws(() => applyTurnInto(section, { ...changedId, block: { ...turned, id: 'new' } }), expect('id'));
});
