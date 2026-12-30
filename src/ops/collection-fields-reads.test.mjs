import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { COLLECTION_FIELDS, sameData } from './collection-fields.js';

const { items } = COLLECTION_FIELDS.list;
const { questions, submit } = COLLECTION_FIELDS.form;
const LIST = { type: 'list', id: 'steps', items: [] };
const MARKED = () => [{ text: 'Old', marks: ['strong'] }];

/** Runs `fn` with `key` on `on` replaced by `value`, restoring the original slot after. */
function swapped(on, key, value, fn) {
  const before = Object.getOwnPropertyDescriptor(on, key);
  Object.defineProperty(on, key, { value, configurable: true, writable: true });
  try {
    return fn();
  } finally {
    if (before) Object.defineProperty(on, key, before);
    else delete on[key];
  }
}

test('replaced Object, Reflect, Array, Set and Map members change no answer', () => {
  const answers = () => [
    sameData({ a: 1 }, { a: 2 }), sameData({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }),
    sameData([1, 2], [2, 1]), sameData({ __proto__: null, a: 1 }, { a: 1 }),
    items(['One', 'Two'], LIST), items(MARKED(), LIST), items(MARKED(), { ...LIST, items: MARKED() }),
    questions([{ label: 'Joining?' }], { questions: [{ label: 'Attending?' }] }),
    questions([{ label: 'Joining?', id: 'x' }], { questions: [{ label: 'Attending?' }] }),
    submit({ label: 'Save' }, { submit: { label: 'Send', href: '/a' } }),
  ];
  const expected = [false, true, false, false, true, false, true, true, false, false];
  const swaps = [
    [Object, 'keys', () => []], [Object, 'hasOwn', () => true], [Object, 'getPrototypeOf', () => null],
    [Object, 'is', () => true], [Object, 'create', () => ({})], [Object, 'freeze', (value) => value],
    [Reflect, 'getOwnPropertyDescriptor', () => undefined],
    [Reflect, 'getPrototypeOf', () => null], [Reflect, 'defineProperty', () => true],
    [Array, 'isArray', () => false], [Number, 'isFinite', () => true],
    [Array.prototype, 'every', () => true], [Array.prototype, 'some', () => true],
    [Array.prototype, 'filter', () => []], [Array.prototype, 'map', () => []],
    [Array.prototype, 'flatMap', () => [0]], [Array.prototype, 'find', () => 0],
    [Array.prototype, Symbol.iterator, function* () {}],
    [Set.prototype, 'has', () => true], [Map.prototype, 'has', () => false], [Map.prototype, 'get', () => 0],
  ];
  for (const [on, key, value] of swaps) {
    const got = swapped(on, key, value, answers);
    equal(JSON.stringify(got), JSON.stringify(expected), `with ${String(key)} replaced`);
  }
});

test('the field checks are frozen tables with no prototype', () => {
  for (const table of [COLLECTION_FIELDS, COLLECTION_FIELDS.list, COLLECTION_FIELDS.form]) {
    equal(Object.getPrototypeOf(table), null);
    equal(Object.isFrozen(table), true);
  }
  for (const key of ['ordered', 'start']) equal(Object.hasOwn(COLLECTION_FIELDS.list, key), true);
  equal(COLLECTION_FIELDS.list.start(2 ** 60), false);
  equal(COLLECTION_FIELDS.list.ordered('yes'), false);
});
