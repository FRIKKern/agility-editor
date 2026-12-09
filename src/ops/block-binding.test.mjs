import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyBlockBinding, isBlockBindingOp } from './block-binding.js';
import { OpRefused } from './place.js';

/** @typedef {import('./block-binding.js').BlockBindingOp} BlockBindingOp */

/** @returns {import('../model/types.js').Section} */
const section = () => ({
  type: 'section', id: 's1',
  blocks: [
    { type: 'heading', id: 'h1', heading: 'Welcome' },
    { type: 'paragraph', id: 'p1', text: 'Body', binding: { field: 'summary', mode: 'text' } },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, frames: { wide: { cols: 24, ref: true } },
    relations: [],
  },
});
const refused = (code) => (/** @type {unknown} */ error) => error instanceof OpRefused && error.code === code;

test('set-block-binding attaches a binding and its inverse clears it', () => {
  const before = section();
  const frozen = structuredClone(before);
  const { section: after, inverse } = applyBlockBinding(before, { op: 'set-block-binding', id: 'h1', field: 'title' });
  assert.deepEqual(before, frozen, 'the input section is not changed');
  assert.deepEqual(after.blocks[0], { type: 'heading', id: 'h1', heading: 'Welcome', binding: { field: 'title' } });
  assert.equal(after.blocks[1], before.blocks[1]);
  assert.deepEqual(inverse, { op: 'clear-block-binding', id: 'h1' });
  assert.deepEqual(applyBlockBinding(after, inverse).section, before);
});

test('rebinding and unbinding restore the previous binding through a plain-data inverse', () => {
  const before = section();
  const rebound = applyBlockBinding(before, {
    op: 'set-block-binding', section: 's1', id: 'p1', field: 'lead', mode: 'rich',
  });
  assert.deepEqual(rebound.section.blocks[1].binding, { field: 'lead', mode: 'rich' });
  assert.deepEqual(rebound.inverse,
    { op: 'set-block-binding', section: 's1', id: 'p1', field: 'summary', mode: 'text' });
  const unbound = applyBlockBinding(before, { op: 'clear-block-binding', id: 'p1' });
  assert.equal('binding' in unbound.section.blocks[1], false);
  for (const { section: next, inverse } of [rebound, unbound]) {
    // The editor clones ops before it stores and emits them, so the inverse must survive a clone.
    assert.deepEqual(applyBlockBinding(next, structuredClone(inverse)).section, before);
  }
});

test('refuses ops that name no block, no binding, a bad path or a bad mode', () => {
  const s = section();
  /** @type {[unknown, string][]} */
  const cases = [
    [{ op: 'set-block-binding', id: 'missing', field: 'title' }, 'block'],
    [{ op: 'set-block-binding', section: 's2', id: 'h1', field: 'title' }, 'section'],
    [{ op: 'clear-block-binding', id: 'h1' }, 'binding'],
    [{ op: 'set-block-binding', id: 'h1', field: '__proto__' }, 'binding-path'],
    [{ op: 'set-block-binding', id: 'h1', field: 'a..b' }, 'binding-path'],
    [{ op: 'set-block-binding', id: 'h1', field: 'title', mode: 'html' }, 'binding-type'],
    [{ op: 'set-block-binding', id: 'h1', field: 'title', fallback: 3 }, 'binding-fallback'],
    [{ op: 'place', id: 'h1' }, 'op'],
  ];
  for (const [op, code] of cases) {
    // Some fixtures have deliberately invalid op shapes to exercise runtime validation.
    assert.throws(() => applyBlockBinding(s, /** @type {BlockBindingOp} */ (op)), refused(code), JSON.stringify(op));
  }
  assert.deepEqual(s, section());
});

test('the inverse keeps the fallback and carries only field, mode and fallback', () => {
  const before = section();
  before.blocks[0].binding = { field: 'title', mode: 'text', fallback: 'Untitled' };
  const { section: after, inverse } = applyBlockBinding(before, { op: 'clear-block-binding', section: 's1', id: 'h1' });
  assert.deepEqual(inverse,
    { op: 'set-block-binding', section: 's1', id: 'h1', field: 'title', mode: 'text', fallback: 'Untitled' });
  assert.deepEqual(applyBlockBinding(after, structuredClone(inverse)).section, before);
  const fallback = applyBlockBinding(section(), { op: 'set-block-binding', id: 'h1', field: 'title', fallback: '' });
  assert.deepEqual(fallback.section.blocks[0].binding, { field: 'title', fallback: '' });
});

test('a stored binding with foreign keys or a bad shape is refused, so its keys never reach the inverse', () => {
  /** @type {[unknown, string][]} */
  const stored = [
    [{ field: 'title', op: 'remove-block' }, 'binding'],
    [{ field: 'title', id: 'p1' }, 'binding'],
    [{ field: 'title', section: 's9' }, 'binding'],
    [{ field: 'title', ifRev: '9' }, 'binding'],
    ['title', 'binding'],
    [null, 'binding'],
    [['title'], 'binding'],
    [{ mode: 'text' }, 'binding-path'],
    [{ field: 'title', mode: 'html' }, 'binding-type'],
    [{ field: 'title', fallback: 3 }, 'binding-fallback'],
  ];
  /** @type {BlockBindingOp[]} */
  const ops = [{ op: 'clear-block-binding', id: 'h1' }, { op: 'set-block-binding', id: 'h1', field: 'lead' }];
  for (const [binding, code] of stored) {
    const s = section();
    s.blocks[0].binding = binding;
    const frozen = structuredClone(s);
    for (const op of ops) {
      assert.throws(() => applyBlockBinding(s, op), refused(code), JSON.stringify([binding, op]));
    }
    assert.deepEqual(s, frozen);
  }
});

test('recognises only the two host-local binding verbs, never the session verbs', () => {
  assert.equal(isBlockBindingOp({ op: 'set-block-binding', id: 'h1', field: 'title' }), true);
  assert.equal(isBlockBindingOp({ op: 'clear-block-binding', id: 'h1' }), true);
  for (const op of [null, [], 'set-block-binding', { op: 'patch-block' }, { op: 'add-doc-field' },
    { op: 'bind-field', id: 'h1', field: 'title' }, { op: 'unbind-field', id: 'h1' }]) {
    assert.equal(isBlockBindingOp(op), false);
  }
});
