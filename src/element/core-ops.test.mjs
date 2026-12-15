import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createM1Page } from '../model/m1-page.js';
import { applyBlockPatch } from '../ops/patch-block.js';
import { fromCoreOp, toCoreOp } from './core-ops.js';
import { mount } from './embed-harness.mjs';

test('patch and inverse round-trip through JSON with nested slots, arrays, null, empty and false values', () => {
  const meta = { op: 'patch-block', id: 'h1', section: 's1', ifRev: 'r1', expectedVersion: 4 };
  const set = { slots: { body: [{ marks: [], text: 'å' }], extra: null }, title: '', visible: false, depth: 0 };
  const local = { ...meta, set };
  const wire = toCoreOp(local);
  assert.deepEqual(wire, { ...meta, patch: set });
  assert.deepEqual(fromCoreOp(JSON.parse(JSON.stringify(wire))), local);
  wire.patch.slots.body[0].text = 'modified';
  assert.equal(set.slots.body[0].text, 'å');
  assert.deepEqual(toCoreOp({ ...meta, patch: set }), { ...meta, patch: set });

  const before = createM1Page();
  const { section, inverse } = applyBlockPatch(before, { ...meta, set: { heading: 'New', level: 3 } });
  const back = toCoreOp(inverse);
  assert.deepEqual(back.patch, { heading: 'Welcome', level: 1 });
  assert.deepEqual(applyBlockPatch(section, fromCoreOp(JSON.parse(JSON.stringify(back)))).section, before);
});

test('refuse ambiguous patches and values or inverses Core cannot express', () => {
  const op = /** @type {const} */ ({ op: 'patch-block', id: 'h1' });
  assert.throws(() => toCoreOp({ ...op, set: { heading: 'A' }, patch: { heading: 'B' } }), { code: 'patch' });
  for (const value of [undefined, NaN, Infinity, { nested: [undefined] }])
    assert.throws(() => toCoreOp({ ...op, set: { label: value } }), { code: 'patch' });
  const { el, details } = mount({ contract: '0.2' });
  const calls = [];
  el.accept = (ops) => calls.push(ops);
  assert.equal(el.apply({ ...op, set: { anchor: 'new' } }), false, 'undo would require deleting a new key');
  assert.equal(details('error')[0].code, 'patch');
  assert.deepEqual(calls, []);
  assert.equal(el.undo(), false);
});

for (const op of ['set-block-binding', 'clear-block-binding', 'restore-removed-block']) {
  test(`0.2 refuses the whole batch containing ${op} before host acceptance`, () => {
    const local = { op, id: 'h1', field: 'title' };
    assert.throws(() => toCoreOp(local), { code: 'unsupported-op' });
    assert.throws(() => fromCoreOp(local), { code: 'unsupported-op' });
    const { el, details } = mount({ contract: '0.2' });
    const calls = [], before = el.section;
    el.accept = (ops) => calls.push(ops);
    const ops = [{ op: 'patch-block', id: 'p1', set: { text: 'Also refused' } }, local];
    assert.equal(el.apply(/** @type {any} */ (ops)), false);
    assert.deepEqual(calls, []);
    assert.deepEqual(el.section, before);
    assert.equal(details('error')[0].code, 'unsupported-op');
    assert.deepEqual(details('ops'), []);
    assert.equal(el.undo(), false);
  });
}

test('0.2 blocks a local restore inverse in existing history and preserves that step', () => {
  const { el, details } = mount();
  const before = el.section;
  assert.ok(el.apply({ op: 'remove-block', id: 'h1' }));
  el.contract = '0.2';
  const calls = [];
  el.accept = (ops) => calls.push(ops);
  assert.equal(el.undo(), false);
  assert.deepEqual(calls, []);
  assert.equal(details('error')[0].code, 'unsupported-op');
  el.contract = '0.1';
  el.accept = null;
  assert.ok(el.undo());
  assert.deepEqual(el.section, before);
});

test('0.2 refuses a 0.1 redo whose inverse would delete a new heading anchor', () => {
  const { el, details } = mount({ contract: '0.1' });
  assert.ok(el.apply({ op: 'patch-block', id: 'h1', set: { anchor: 'new' } }));
  const edited = el.section;
  assert.ok(el.undo());
  const before = el.section, rev = el.rev, batches = details('ops'), calls = [];
  el.contract = '0.2';
  el.accept = (ops) => calls.push(ops);
  assert.equal(el.redo(), false);
  assert.deepEqual(calls, []);
  assert.equal(details('error')[0].code, 'patch');
  assert.deepEqual(details('ops'), batches);
  assert.deepEqual(el.section, before);
  assert.equal(el.rev, rev);
  assert.ok(el.canRedo());
  assert.equal(el.undo(), false);
  el.contract = '0.1';
  el.accept = null;
  assert.ok(el.redo());
  assert.deepEqual(el.section, edited);
});

test('a child move requires its explicit section before tagging and sends sibling anchors on undo', async () => {
  const { el, details } = mount({ contract: '0.2' });
  const before = el.section, calls = [];
  el.accept = async (ops) => {
    calls.push(ops);
    return { rev: String(calls.length), field_revs: {} };
  };
  const move = /** @type {const} */ ({ op: 'move-block', id: 'h1', to: 2 });
  for (const section of [undefined, '', 'other']) {
    assert.equal(el.apply({ ...move, section }), false);
    assert.equal(details('error').at(-1).code, 'section');
  }
  assert.deepEqual(calls, []);
  const scoped = { ...move, section: 's1' };
  assert.deepEqual(fromCoreOp(toCoreOp(scoped, before), before), scoped);
  assert.ok(el.apply(scoped));
  await setImmediate();
  assert.deepEqual(el.section.blocks.map(({ id }) => id), ['p1', 'img', 'h1', 'a1']);
  assert.ok(el.undo());
  await setImmediate();
  assert.deepEqual(el.section, before);
  assert.deepEqual(calls, [
    [{ op: 'move-block', section: 's1', id: 'h1', after: 'img', ifRev: '0' }],
    [{ op: 'move-block', section: 's1', id: 'h1', after: null, ifRev: '1' }],
  ]);
});

test('0.1 keeps the string fence, set payload and two-key rejection', () => {
  const { el, details } = mount({ contract: '0.1' });
  const calls = [];
  el.accept = (ops, rev) => { calls.push([ops, rev]); return 'r1'; };
  assert.ok(el.apply({ op: 'patch-block', id: 'h1', set: { heading: 'New' } }));
  assert.deepEqual(calls, [[[{
    op: 'patch-block', section: 's1', id: 'h1', set: { heading: 'New' }, ifRev: '0',
  }], '0']]);
  el.accept = () => { throw { code: 'conflict', message: 'Refused', rev: 'r2', fields: [] }; };
  assert.equal(el.undo(), false);
  assert.deepEqual(details('error'), [{ code: 'conflict', message: 'Refused' }]);
  assert.equal(el.rev, 'r1');
});
