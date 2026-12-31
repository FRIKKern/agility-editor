// Field creation reads its state and options once per call as own data, on built-ins taken at load: no getter runs,
// no prototype supplies a slot, a callable proxy is refused before any trap fires, and the next state keeps the
// caller's untouched slots. Every fixture is synthetic.
import assert from 'node:assert/strict';
import test from 'node:test';
import { applyFieldCreation as applyAny, planFieldCreation, undoFieldCreation as undoAny } from './field-create.js';

/** @param {Record<string, unknown>} block */
const fixture = (block) => ({
  section: { id: 'canvas', blocks: [{ id: 'selected', type: 'heading', heading: 'Title', ...block }] },
  schema: { type: 'page', fields: /** @type {unknown[]} */ ([]) },
  doc: /** @type {Record<string, unknown>} */ ({}),
});
/** @param {unknown} state @param {unknown} [options] */
const plan = (state, options) =>
  planFieldCreation(/** @type {never} */ (state), 'selected', /** @type {never} */ (options));
/** @param {unknown} state @param {unknown} op */
const applyFieldCreation = (state, op) => applyAny(/** @type {never} */ (state), /** @type {never} */ (op));
/** @param {unknown} state @param {unknown} op */
const undoFieldCreation = (state, op) => undoAny(/** @type {never} */ (state), /** @type {never} */ (op));

test('no prototype key supplies a slot and no getter runs', () => {
  const planted = ['content', 'binding', 'readOnly', 'locked', 'label', 'type', 'section', '0'];
  const proto = /** @type {Record<string, unknown>} */ (Object.prototype);
  const list = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Array.prototype));
  let fired = 0;
  try {
    for (const key of planted) {
      Object.defineProperty(proto, key, { configurable: true, get() { fired++; return 'planted'; } });
    }
    Object.defineProperty(list, '0', { configurable: true, get() { fired++; return 'planted'; } });
    const state = fixture({});
    const made = plan(state, {});
    const done = applyFieldCreation(state, made);
    undoFieldCreation(done.state, done.inverse);
    assert.equal(made.initialValue, 'Title');
  } finally {
    for (let i = 0; i < planted.length; i++) delete proto[planted[i]];
    delete list['0'];
  }
  assert.equal(fired, 0);
  const getter = fixture({});
  Object.defineProperty(getter.section, 'blocks', { enumerable: true, get() { fired++; return []; } });
  assert.throws(() => plan(getter), { code: 'field-state' });
  const accessor = fixture({});
  Object.defineProperty(accessor.section.blocks[0], 'heading', { enumerable: true, get() { fired++; return 'x'; } });
  assert.throws(() => plan(accessor), { code: 'block' });
  const inner = { blocks: [] };
  const nested = fixture({ type: 'paragraph', content: inner });
  Object.defineProperty(inner, 'blocks', { enumerable: true, get() { fired++; return []; } });
  assert.throws(() => plan(nested), { code: 'binding-value' });
  assert.equal(fired, 0);
});
