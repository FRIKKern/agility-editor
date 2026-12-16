import test from 'node:test';
import assert from 'node:assert/strict';
import { lossLedger } from '../model/loss-ledger.js';
import { applyTurnInto } from './turn-into.js';

/** @typedef {import('./turn-into.js').TurnIntoOp} TurnIntoOp */

/** @param {import('../model/types.js').Block[]} blocks @returns {import('../model/types.js').Section} */
const section = (blocks) => ({
  type: 'section', id: 's1', blocks,
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, frames: { wide: { cols: 12 } },
    relations: [] },
});
const refusedWith = (code) => ({ name: 'OpRefused', code });

test('catalog types beyond the palette turn into each other with their exact ledger, and one inverse undoes it', () => {
  const list = { id: 'l1', type: 'list', ordered: true, start: 3, task: false, items: ['One', 'Two'], marker: 'x' };
  const input = section([list]);
  const ledger = lossLedger('list', 'cards');
  assert.deepEqual(ledger.kept, ['items']);
  const op = /** @type {TurnIntoOp} */ ({ op: 'turn-into', id: 'l1', type: 'cards', map: { items: 'items' },
    drops: ['marker', 'ordered', 'start', 'task'] });
  const done = applyTurnInto(structuredClone(input), op);
  assert.deepEqual(done.section.blocks, [{ id: 'l1', type: 'cards', items: ['One', 'Two'] }]);
  assert.deepEqual(done.inverse.block, list);
  assert.deepEqual(applyTurnInto(done.section, done.inverse).section, input);

  const text = { id: 't1', type: 'text', text: 'Plain words', align: 'start', binding: { field: 'doc.body' } };
  const map = { text: 'text', align: 'align' };
  const rich = applyTurnInto(section([text]), { op: 'turn-into', id: 't1', type: 'rich-text', map, drops: [] });
  assert.deepEqual(rich.section.blocks[0], { ...text, type: 'rich-text' });
  assert.equal(lossLedger('text', 'rich-text').roundTrip.exact, true);
});

test('a catalog op whose drops disagree with the planner is refused and the section is kept', () => {
  const block = { id: 'v1', type: 'video', src: 'clip.mp4', poster: 'still.png', loop: true };
  const input = section([block]);
  const base = { op: /** @type {const} */ ('turn-into'), id: 'v1', type: 'figure', map: { src: 'src' } };
  for (const drops of [[], ['poster'], ['poster', 'loop'], ['loop', , 'poster'], ['loop', 'poster', 'poster']]) {
    assert.throws(() => applyTurnInto(input, { ...base, drops }), refusedWith('drops'));
  }
  assert.deepEqual(applyTurnInto(input, { ...base, drops: ['loop', 'poster'] }).section.blocks[0],
    { id: 'v1', type: 'figure', src: 'clip.mp4' });
  assert.deepEqual(input, section([block]));
});

test('prototype-named and unknown types are refused for the conversion and for its inverse', () => {
  const input = section([{ id: 'p1', type: 'paragraph', text: 'Words' }]);
  for (const type of ['__proto__', 'constructor', 'toString', 'section', 'missing']) {
    assert.throws(() => applyTurnInto(input, { op: 'turn-into', id: 'p1', type, map: {}, drops: ['text'] }),
      refusedWith('type'));
    assert.throws(() => applyTurnInto(input, { op: 'replace-block', id: 'p1', block: { id: 'p1', type } }),
      refusedWith('type'));
  }
  const stored = section([{ id: 'x1', type: 'constructor', text: 'Words' }]);
  assert.throws(() => applyTurnInto(stored, { op: 'turn-into', id: 'x1', type: 'paragraph', map: {}, drops: [] }),
    refusedWith('type'));
  const proto = JSON.parse('{"__proto__": "text"}');
  assert.throws(() => applyTurnInto(input, { op: 'turn-into', id: 'p1', type: 'heading', map: proto, drops: [] }),
    refusedWith('map'));
});
