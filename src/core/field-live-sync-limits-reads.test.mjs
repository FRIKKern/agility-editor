// Live field edits count every visit, memo hits and primitives too, and every own key against the call's own step
// budget, and hold a depth cap however a shared value is first met.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OpRefused } from '../ops/place.js';
import * as live from './field-live-sync.js';

// As field-live-sync-read.js sets them.
const MAX_DEPTH = 64, MAX_STEPS = 0x40000;
const history = live.createFieldLiveHistory;
/** @param {unknown[]} args @returns {ReturnType<typeof live.applyBoundFieldEdit>} */
const applyBoundFieldEdit = (...args) => Reflect.apply(live.applyBoundFieldEdit, null, args);
/** @param {unknown[]} args @returns {ReturnType<typeof live.resolveBoundValues>} */
const resolveBoundValues = (...args) => Reflect.apply(live.resolveBoundValues, null, args);
const layout = () => ({ mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
  frames: { wide: { cols: 24, ref: true, places: {} } } });
/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/types.js').Section & { blocks: BindingBlock[] }} Section */
/** @typedef {import('../ops/binding.js').BindingState<Section>} State */
/** @param {unknown[]} [extra] @returns {State} */
const fixture = (extra = []) => /** @type {State} */ (/** @type {unknown} */ ({
  doc: { hero: { title: 'Old' }, body: { blocks: [] } },
  schema: { type: 'page', fields: [{ name: 'hero.title', type: 'string', title: 'Title' },
    { name: 'body', type: 'portableDoc', title: 'Body' }] },
  section: { type: 'section', id: 's', layout: layout(), blocks: [
    { id: 'heading', type: 'heading', heading: 'Old', level: 1, binding: { field: 'hero.title' } },
    { id: 'rich', type: 'rich-text', binding: { field: 'body' } }, ...extra] },
}));
/** @param {string} code @param {RegExp} [message] */
const refused = (code, message = /./) => (/** @type {unknown} */ e) => e instanceof OpRefused && e.code === code
  && message.test(e.message);

test('memo hits count against the call budget, which is the call\'s own', () => {
  const wide = 600, block = { type: 'paragraph', ...Object.fromEntries(Array.from({ length: wide - 1 },
    (_, i) => [`k${i}`, i])) };
  // Keys, descriptors and primitives read once stay far under the budget; only repeats pass it.
  assert.ok(4 * (wide + wide + 40) < MAX_STEPS / 16 && wide * (wide + 1) > MAX_STEPS);
  const many = () => fixture(Array(wide).fill(block));
  assert.throws(() => applyBoundFieldEdit(many(), { id: 'nope', value: 'x' }, history()), refused('field-data',
    /too large/));
  assert.throws(() => resolveBoundValues(many()), refused('field-data', /too large/));
  assert.equal(resolveBoundValues(fixture(Array(8).fill(block))).section.blocks.length, 10, 'a fresh budget');
});

test('the depth cap holds however a shared value is first met', () => {
  /** @param {number} n @param {unknown} leaf @returns {unknown} */
  const chain = (n, leaf) => n === 0 ? leaf : { next: chain(n - 1, leaf) };
  const rich = (/** @type {unknown} */ value) => applyBoundFieldEdit(fixture(), { id: 'rich', value }, history());
  const deep = () => ({ blocks: [], next: chain(MAX_DEPTH + 4, 1) });
  const state = fixture();
  state.doc.body = deep();
  assert.throws(() => applyBoundFieldEdit(state, { id: 'rich', value: deep() }, history()),
    refused('field-data', /too deeply/));
  assert.ok(rich({ blocks: [], next: chain(MAX_DEPTH - 8, 1) }).state, 'shallower values compare');
  for (const order of [['a', 'b'], ['b', 'a']]) {
    const tall = () => chain(12, 'leaf'), shared = tall(), other = tall();
    /** @param {unknown} sub */
    const shape = (sub) => Object.fromEntries([['blocks', []], ...order.map((key) => [key, key === 'a' ? sub
      : chain(MAX_DEPTH - 6, sub)])]);
    const both = fixture();
    both.doc.body = shape(shared);
    assert.throws(() => applyBoundFieldEdit(both, { id: 'rich', value: shape(other) }, history()),
      refused('field-data', /too deeply/), `order ${order}`);
  }
});

test('an equal primitive past the depth cap is refused, as an unequal one is', () => {
  /** @param {number} n @returns {unknown} */
  const chain = (n) => n === 0 ? 1 : { next: chain(n - 1) };
  /** @param {number} n */
  const at = (n) => {
    const state = fixture();
    state.doc.body = { blocks: [], next: chain(n) };
    return () => applyBoundFieldEdit(state, { id: 'rich', value: { blocks: [], next: chain(n) } }, history());
  };
  assert.throws(at(MAX_DEPTH), refused('field-data', /too deeply/), 'the leaf sits at depth 65');
  assert.ok(at(MAX_DEPTH - 1)().state, 'a leaf at depth 64 compares');
});

test('each comparison starts fresh: one shared slot value matches every equal copy', () => {
  const state = fixture(), shared = { blocks: [] };
  state.doc.body = { blocks: [] };
  state.section.blocks[1].content = shared;
  state.section.blocks.push({ id: 'rich2', type: 'rich-text', binding: { field: 'body' }, content: shared });
  const blocks = resolveBoundValues(state).section.blocks;
  assert.equal(blocks[1], state.section.blocks[1]);
  assert.equal(blocks[2], state.section.blocks[2], 'the second block, compared afresh, is unchanged too');
});

test('the schema is held to its shape before bindingFinding reads any field', () => {
  /** @type {string[]} */ const log = [];
  const state = fixture();
  state.schema.fields = new Proxy(state.schema.fields, { ownKeys: (t) => [...Reflect.ownKeys(t), '99'],
    getOwnPropertyDescriptor: (t, key) => (log.push(String(key)), Reflect.getOwnPropertyDescriptor(t, key)) });
  assert.throws(() => resolveBoundValues(state), refused('field-data', /dense list/));
  assert.deepEqual(log.filter((key) => key !== 'length'), [], 'no field was described');
});

test('the document is read once: a value it gives on a second read never reaches a block', () => {
  let reads = 0;
  const state = fixture();
  state.doc = new Proxy(state.doc, { getOwnPropertyDescriptor: (t, key) => {
    if (key !== 'hero') return Reflect.getOwnPropertyDescriptor(t, key);
    reads++;
    return { value: { title: reads === 1 ? 'Good' : 42 }, writable: true, enumerable: true, configurable: true };
  } });
  assert.equal(resolveBoundValues(state).section.blocks[0].content, 'Good');
  assert.equal(reads, 1);
});
