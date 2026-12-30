import assert from 'node:assert/strict';
import test from 'node:test';
import { applyBindingOp } from './binding.js';

/** @typedef {{ state: { section: { blocks: Record<string, unknown>[] }, doc: Record<string, Record<string, unknown>> },
 *   inverse: Record<PropertyKey, unknown> }} Done */
/** The op under test, typed for the hostile input these tests hand it. */
const run = /** @type {(state: unknown, op: unknown) => Done} */ (/** @type {unknown} */ (applyBindingOp));

function fixture() {
  return {
    section: { blocks: [
      { type: 'heading', id: 'h', heading: 'Standalone', level: 1, text: 'Old', binding: { field: 'title' } },
      { type: 'text', id: 'p', text: 'Standalone' },
    ] },
    doc: { title: 'Live', hero: { subtitle: 'Sub' } },
    schema: { type: 'page', fields: [
      { name: 'title', title: 'Title', type: 'string' }, { name: 'hero.subtitle', title: 'Sub', type: 'text' },
    ] },
  };
}

test('MISSING and an own undefined differ: an own initialValue of undefined is a seed, and refused', () => {
  const field = { name: 'note', title: 'Note', type: 'string' };
  const added = run(fixture(), { op: 'add-doc-field', field });
  assert.equal(Object.hasOwn(added.state.doc, 'note'), false);
  assert.throws(() => run(fixture(), { op: 'add-doc-field', field, initialValue: undefined }),
    { code: 'binding-value' });
});

test('an inverse copied as ordinary data still restores, and a forged one is refused', () => {
  const before = fixture();
  const done = run(before, { op: 'set-bound-value', id: 'h', value: 'Edited' });
  const [token] = Object.getOwnPropertySymbols(done.inverse);
  const copied = { op: done.inverse.op, [token]: structuredClone(done.inverse[token]) };
  assert.deepEqual(run(done.state, copied).state, before);
  for (const payload of [null, { update: {}, reverse: 'drop' }, { update: { value: { path: ['__proto__'] } },
    reverse: 'set-bound-value' }]) {
    assert.throws(() => run(done.state, { op: 'set-bound-value', [token]: payload }), { code: 'op' });
  }
});
