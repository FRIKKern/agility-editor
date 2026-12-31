// Field creation refuses inexact lists before any item is described, holds one read budget and one depth cap per
// call (a memo hit, a primitive and an undefined slot each spend a step, and a reused copy keeps its height), and
// refuses a cycle by name. Every fixture is synthetic.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, STEPS } from './field-create-read.js';
import { planFieldCreation } from './field-create.js';

/** @param {Record<string, unknown>} block */
const fixture = (block) => ({
  section: { id: 'canvas', blocks: [{ id: 'selected', type: 'paragraph', text: 'Body', ...block }] },
  schema: { type: 'page', fields: /** @type {unknown[]} */ ([]) },
  doc: /** @type {Record<string, unknown>} */ ({}),
});
/** @param {unknown} state @param {unknown} [options] */
const plan = (state, options) =>
  planFieldCreation(/** @type {never} */ (state), 'selected', /** @type {never} */ (options));

/** A list proxy whose keys and length the test sets, logging each key described. @param {unknown[]} items
 * @param {{ keys?: PropertyKey[], length?: unknown }} lie @param {PropertyKey[]} described */
function lying(items, lie, described) {
  return new Proxy(items, {
    ownKeys: (target) => /** @type {(string | symbol)[]} */ (lie.keys ?? Reflect.ownKeys(target)),
    getOwnPropertyDescriptor(target, key) {
      described.push(key);
      if (key === 'length' && 'length' in lie) return { value: lie.length, writable: true, configurable: false };
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
}

test('refuses an inexact block or field list before any item is described', () => {
  const block = { id: 'selected', type: 'heading', heading: 'Title' };
  /** @type {{ keys?: PropertyKey[], length?: unknown }[]} */
  const lies = [{ length: 3 }, { length: 0.5 }, { length: -1 }, { length: 2 ** 32 }, { length: '1' },
    { keys: ['0', 'length', 'extra'] }, { keys: ['0', 'length', Symbol('x')] }, { keys: ['00', 'length'] },
    { keys: ['1', 'length'] }, { keys: ['0'] }];
  for (let i = 0; i < lies.length; i++) {
    const lie = lies[i];
    /** @type {PropertyKey[]} */ const described = [];
    const blocks = lying([block], lie, described);
    assert.throws(() => plan({ ...fixture({}), section: { id: 'canvas', blocks } }), { code: 'field-state' });
    assert.ok(!described.includes('0') && !described.includes('1'), `an item was described for lie ${i}`);
    const fields = lying([{ name: 'kept', type: 'text' }], lie, []);
    const state = fixture({});
    assert.throws(() => plan({ ...state, schema: { type: 'page', fields } }), { code: 'field-state' });
  }
  const holes = fixture({});
  holes.section.blocks.length = 3;
  assert.throws(() => plan(holes), { code: 'field-state' });
  const accessor = fixture({});
  Object.defineProperty(accessor.section.blocks, 1, { enumerable: true, get: () => assert.fail('item getter ran') });
  assert.throws(() => plan(accessor), { code: 'field-state' });
});

test('refuses an inexact list inside the block by the block code, and copies an exact one', () => {
  const content = { blocks: lying([{ type: 'text', text: 'One' }], { length: 2 }, []) };
  assert.throws(() => plan(fixture({ content })), { code: 'block' });
  const exact = plan(fixture({ content: { blocks: [{ type: 'text', text: 'One' }] } }));
  assert.equal(exact.type, 'rich-text');
  assert.equal(Object.getPrototypeOf(exact.initialValue), Object.prototype);
  assert.ok(Object.isFrozen(exact.initialValue));
});

test('a memo hit spends a step, so shared items alone push a call past its budget', () => {
  const shared = { kind: 'leaf' };
  // Fresh reads stay near half the budget: one list's keys and one leaf. Only the memo hits push it over.
  const count = Math.ceil(STEPS / 2) + 10;
  const items = new Array(count).fill(shared);
  assert.throws(() => plan(fixture({ type: 'custom', content: 'Body', extra: items })),
    { code: 'field-state', message: /read steps/ });
  const fewer = new Array(Math.floor(STEPS / 4)).fill(shared);
  assert.equal(plan(fixture({ type: 'custom', content: 'Body', extra: fewer })).type, 'text');
});

test('a primitive and an undefined slot each spend a step, and each call has its own budget', () => {
  const half = Math.ceil(STEPS / 2) + 10;
  assert.throws(() => plan(fixture({ extra: new Array(half).fill(0) })), { code: 'field-state' });
  assert.throws(() => plan(fixture({ extra: new Array(half).fill(undefined) })), { code: 'field-state' });
  // Each call alone stays under the budget; the two together would not.
  const part = new Array(Math.floor(STEPS * 0.3)).fill(0);
  for (let i = 0; i < 2; i++) assert.equal(plan(fixture({ extra: part })).type, 'text');
});

test('refuses a chain past DEPTH, a reused copy that would nest past it, and a cycle', () => {
  /** @param {number} levels @param {unknown} [end] */
  const chain = (levels, end = 'end') => {
    let value = end;
    for (let i = 0; i < levels; i++) value = { next: value };
    return value;
  };
  assert.throws(() => plan(fixture({ extra: chain(DEPTH) })), { code: 'field-state', message: /deeper/ });
  assert.equal(plan(fixture({ extra: chain(DEPTH - 10) })).type, 'text');
  const tall = chain(DEPTH - 100);
  assert.equal(plan(fixture({ extra: tall, more: tall })).type, 'text');
  const deeper = { code: 'field-state', message: /deeper/ };
  assert.throws(() => plan(fixture({ extra: tall, more: chain(120, tall) })), deeper);
  const empty = {};
  assert.equal(plan(fixture({ extra: empty, more: chain(DEPTH - 10, empty) })).type, 'text');
  /** @type {Record<string, unknown>} */ const loop = { name: 'loop' };
  loop.self = loop;
  assert.throws(() => plan(fixture({ extra: loop })), { code: 'block', message: /cycle/ });
});
