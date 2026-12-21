import assert from 'node:assert/strict';
import test from 'node:test';
import * as typed from './inspector-fields.js';
import { MAX_DEPTH, MAX_VISITS, inspectorReader } from './inspector-fields-read.js';

// Hostile and loosely typed input is the point here, so the verbs are called untyped.
const { buildInspectorFieldView } = /** @type {Record<string, Function>} */ (/** @type {unknown} */ (typed));

/** A rich block bound to `body`, with `body` stored as `blocks`. @param {unknown} blocks */
function bound(blocks) {
  return {
    section: { id: 'page', blocks: [{ id: 'selected', type: 'paragraph', binding: { field: 'body', mode: 'rich' } }] },
    schema: { type: 'page', fields: [{ name: 'body', type: 'portableDoc', title: 'Body' }] },
    doc: { body: { blocks } },
  };
}
const shown = (/** @type {unknown} */ state) => buildInspectorFieldView(state, 'web', 'selected');
const refusedAsStale = (/** @type {unknown} */ state) => assert.deepEqual(shown(state).warnings, ['stale-binding']);
/** Past the budget a call answers as for an unreadable state: the whole field-state view, nothing half read. */
const refusedAsSpent = (/** @type {unknown} */ state) => assert.deepEqual(shown(state), shown(null));

/** `levels` records around `leaf`. @param {number} levels @param {unknown} leaf */
function nest(levels, leaf) {
  let value = leaf;
  for (let i = 0; i < levels; i++) value = { inner: value };
  return value;
}

test('depth is capped, a list one level deeper for its length, never a stack overflow', () => {
  // The stored value is depth 0 and its blocks list depth 1, so a block sits at depth 2.
  const room = MAX_DEPTH - 2;
  assert.deepEqual(shown(bound([nest(room, {})])).warnings, []);
  refusedAsStale(bound([nest(room + 1, {})]));
  // An empty list at the last level still has a length one level below it.
  refusedAsStale(bound([nest(room, [])]));
  assert.deepEqual(shown(bound([nest(room - 1, [])])).warnings, []);
  refusedAsStale(bound([nest(100_000, {})]));
});

test('a shared value is checked for depth wherever it is met again', () => {
  const shared = nest(MAX_DEPTH - 2, {});
  assert.deepEqual(shown(bound([shared, shared])).warnings, []);
  refusedAsStale(bound([shared, { a: { b: shared } }]));
});

test('a cycle is unreadable through string, symbol and non-enumerable keys alike', () => {
  const plain = /** @type {Record<PropertyKey, unknown>} */ ({});
  plain.self = plain;
  const symbol = /** @type {Record<PropertyKey, unknown>} */ ({});
  symbol[Symbol('self')] = { back: symbol };
  const hidden = Object.defineProperty({}, 'self', { value: null, writable: true, enumerable: false });
  Reflect.set(hidden, 'self', hidden);
  for (const value of [plain, symbol, hidden]) refusedAsStale(bound([value]));
});

test('the budget is one per call and charges every key, symbol and non-enumerable ones too', () => {
  /** A record of `width` keys, every other one a symbol and every third one hidden. @param {number} width */
  const wide = (width) => {
    const value = {};
    for (let i = 0; i < width; i++)
      Object.defineProperty(value, i % 2 ? Symbol(String(i)) : `k${i}`, { value: 1, enumerable: i % 3 !== 0 });
    return value;
  };
  // Each key costs one step listed and one step copied.
  refusedAsSpent(bound([wide(MAX_VISITS / 2)]));
  const fits = bound([wide(MAX_VISITS / 4)]);
  assert.deepEqual(shown(fits).warnings, []);
  // A fresh call has a fresh budget.
  assert.deepEqual(shown(fits).warnings, []);
});

test('a shared value is charged its whole size on every walk, a shared list its length too', () => {
  const part = {};
  for (let i = 0; i < MAX_VISITS / 8; i++) part[`k${i}`] = i;
  assert.deepEqual(shown(bound([part])).warnings, []);
  refusedAsSpent(bound([part, part, part, part, part]));
  const list = Array.from({ length: MAX_VISITS / 8 }, () => 0);
  assert.deepEqual(shown(bound([list])).warnings, []);
  refusedAsSpent(bound([list, list, list, list, list]));
});

test('the shape read shares the budget: past it the state is field-state, never a hang', () => {
  const state = bound([{ type: 'text', text: 'Hi' }]);
  const many = Array.from({ length: MAX_VISITS }, (_, i) => ({ name: `f${i}`, type: 'string' }));
  refusedAsSpent({ ...state, schema: { type: 'page', fields: many } });
});

test('a block listed many times is scanned, and charged, every time it is met', () => {
  const block = /** @type {Record<string, unknown>} */ ({ id: 'other', type: 'heading' });
  for (let i = 0; i < 1000; i++) block[`k${i}`] = i;
  const state = bound([]);
  Reflect.set(state.section, 'blocks', [state.section.blocks[0], ...Array.from({ length: 1000 }, () => block)]);
  refusedAsSpent(state);
  state.section.blocks = state.section.blocks.slice(0, 2);
  assert.deepEqual(shown(state).warnings, []);
});

test('a document too wide for the budget gives no half view and no half gesture', () => {
  const state = bound([{ type: 'text', text: 'Hi' }]);
  for (let i = 0; i < 65_477; i++) /** @type {Record<string, unknown>} */ (state.doc)[`k${i}`] = i;
  const view = shown(state);
  refusedAsSpent(state);
  assert.deepEqual([view.blockId, view.canBind, view.candidates, view.warnings], [null, false, [], ['field-state']]);
  const { applyInspectorFieldAction, planInlineFieldCreation } = /** @type {Record<string, Function>} */ (
    /** @type {unknown} */ (typed));
  const refusal = { ok: false, reason: 'field-state' };
  assert.deepEqual(applyInspectorFieldAction(state, 'web', 'selected', { op: 'unbind-field' }), refusal);
  assert.deepEqual(planInlineFieldCreation(state, 'web', 'selected'), refusal);
});

test('a reader is the call\'s own: no stop token leaves it, and no reader spends another\'s budget', () => {
  const first = inspectorReader(), second = inspectorReader();
  const big = Array.from({ length: MAX_VISITS }, () => 0);
  assert.throws(() => first.snapshot(big), (error) => error instanceof TypeError
    && Object.getOwnPropertyDescriptor(error, 'code')?.value === 'binding-value');
  assert.equal(first.own({ a: 1 }, 'a'), undefined);
  assert.equal(second.own({ a: 1 }, 'a'), 1);
  assert.equal(first.spent(), true);
  assert.equal(second.spent(), false);
  assert.deepEqual(Object.keys(first).sort(), ['dataList', 'dataRecord', 'own', 'plain', 'shallow', 'snapshot',
    'spent', 'spread']);
});
