import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, STEPS } from './binding-read.js';
import { applyBindingOp } from './binding.js';

/** @typedef {{ state: { section: { blocks: Record<string, unknown>[] }, doc: Record<string, Record<string, unknown>> },
 *   inverse: Record<PropertyKey, unknown> }} Done */
/** The op under test, typed for the hostile input these tests hand it. */
const run = /** @type {(state: unknown, op: unknown) => Done} */ (/** @type {unknown} */ (applyBindingOp));

function fixture() {
  return {
    section: { blocks: [
      { type: 'text', id: 'h', text: 'Old', binding: { field: 'body' } },
      { type: 'text', id: 'p', text: 'Standalone' },
    ] },
    doc: { body: { blocks: [] }, hero: { subtitle: 'Sub' } },
    schema: { type: 'page', fields: [
      { name: 'body', title: 'Body', type: 'portableDoc' }, { name: 'hero.subtitle', title: 'Sub', type: 'text' },
    ] },
  };
}

/** `leaf` inside `depth` records. @param {number} depth @param {unknown} leaf */
function nested(depth, leaf) {
  let value = leaf;
  for (let i = 0; i < depth; i++) value = { a: value };
  return value;
}

test('a value is held to DEPTH on its own visit: a string or empty record may sit at DEPTH, not past it', () => {
  /** @param {unknown} blocks */
  const write = (blocks) => run(fixture(), { op: 'set-bound-value', id: 'h', value: { blocks } });
  for (const leaf of ['x', {}, []]) {
    assert.doesNotThrow(() => write([nested(DEPTH - 2, leaf)]));
    assert.throws(() => write([nested(DEPTH - 1, leaf)]), { code: 'binding-value' });
  }
});

test('the budget is the call\'s own: an op over STEPS is refused, and the next op reads afresh', () => {
  const blocks = Array.from({ length: STEPS }, () => 0);
  assert.throws(() => run(fixture(), { op: 'set-bound-value', id: 'h', value: { blocks } }),
    { code: 'budget' });
  const done = run(fixture(), { op: 'set-bound-value', id: 'h', value: { blocks: [] } });
  assert.deepEqual(done.state.doc.body, { blocks: [] });
});

test('a field path deeper than DEPTH is refused before the doc is walked, in an op and an inverse', () => {
  const name = Array.from({ length: DEPTH + 1 }, () => 'a').join('.');
  assert.throws(() => run(fixture(), { op: 'add-doc-field', field: { name, title: 'Deep', type: 'text' } }),
    { code: 'binding-path' });
  assert.throws(() => run(fixture(), { op: 'remove-doc-field', field: name }), { code: 'binding-path' });
  const done = run(fixture(), { op: 'set-bound-value', id: 'h', value: { blocks: [] } });
  const [token] = Object.getOwnPropertySymbols(done.inverse);
  const deep = { update: { value: { path: name.split('.') } }, reverse: 'set-bound-value' };
  assert.throws(() => run(done.state, { op: 'set-bound-value', [token]: deep }), { code: 'op' });
});
