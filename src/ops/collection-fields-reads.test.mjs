import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { COLLECTION_FIELDS, boundCollectionEdit, sameData } from './collection-fields.js';

const { items } = COLLECTION_FIELDS.list;
const { questions, submit } = COLLECTION_FIELDS.form;
const LIST = { type: 'list', id: 'steps', items: [] };
const MARKED = () => [{ text: 'Old', marks: ['strong'] }];
const BOOM = { forged: true };
const boom = () => {
  throw BOOM;
};
const TRAPS = { ownKeys: boom, get: boom, has: boom, getOwnPropertyDescriptor: boom, getPrototypeOf: boom };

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

/** Never throws and answers false, whatever a trap throws. */
function refuses(call) {
  let answer;
  try {
    answer = call();
  } catch (error) {
    answer = error === BOOM ? 'the trap threw through' : `threw ${error?.name}`;
  }
  equal(answer, false);
}

test('getters on stored or proposed data never run and are never the same data', () => {
  let hits = 0;
  const getter = () => ({ get label() {
    hits++;
    return 'Send';
  } });
  equal(sameData(getter(), { label: 'Send' }), false);
  equal(sameData({ list: [getter()] }, { list: [getter()] }), false);
  equal(submit(getter(), { type: 'form', submit: { label: 'Send' } }), false);
  equal(submit({ label: 'Save' }, { type: 'form', submit: getter() }), false);
  equal(questions([getter()], { type: 'form', questions: [{ label: 'Send' }] }), false);
  equal(items([getter()], LIST), false);
  const block = { id: 'steps', get items() {
    hits++;
    return MARKED();
  } };
  equal(items(MARKED(), block), false);
  equal(hits, 0);
});

test('a hostile proxy answers false; what its trap throws never escapes', () => {
  const record = new Proxy({}, TRAPS), array = new Proxy([], TRAPS);
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  for (const value of [record, array, revoked]) {
    refuses(() => sameData(value, {}));
    refuses(() => sameData({}, value));
    refuses(() => sameData([value], [{}]));
    refuses(() => items(value, LIST));
    refuses(() => items(['One'], value));
    refuses(() => questions(value, { type: 'form', questions: [] }));
    refuses(() => questions([], value));
    refuses(() => submit(value, { type: 'form', submit: { label: 'Send' } }));
    refuses(() => submit({ label: 'Save' }, value));
    refuses(() => boundCollectionEdit(value, ['intro']));
    refuses(() => boundCollectionEdit({ type: 'form' }, value));
  }
});

test('a proxy list is read through own slots only, never through its get trap', () => {
  let gets = 0;
  const watched = (target) => new Proxy(target, { get(on, key, receiver) {
    gets++;
    return Reflect.get(on, key, receiver);
  } });
  equal(items(watched(['One', { text: 'Two' }]), LIST), true);
  equal(items(['One'], watched({ type: 'list', items: watched(MARKED()) })), true);
  equal(sameData(watched({ a: [1] }), watched({ a: [1] })), true);
  equal(gets, 0);
});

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

test('a polluted Object.prototype supplies no block field', () => {
  const polluted = [
    ['items', MARKED(), () => items(MARKED(), { type: 'list', id: 'steps' })],
    ['submit', { label: 'Send' }, () => submit({ label: 'Save' }, { type: 'form' })],
    ['questions', [{ label: 'Attending?' }], () => questions([{ label: 'Joining?' }], { type: 'form' })],
    ['type', 'list', () => boundCollectionEdit({ binding: { field: 'steps' } }, ['items'])],
  ];
  for (const [key, value, call] of polluted) equal(swapped(Object.prototype, key, value, call), false, `${key}`);
  let hits = 0;
  const accessor = { get() {
    hits++;
    return MARKED();
  }, set() {
    hits++;
  }, configurable: true };
  Object.defineProperty(Object.prototype, 'items', accessor);
  try {
    equal(items(MARKED(), { type: 'list' }), false);
  } finally {
    Reflect.deleteProperty(Object.prototype, 'items');
  }
  equal(hits, 0);
});

test('index accessors on Array.prototype never fire and a hole never reads through them', () => {
  let hits = 0;
  const question = { label: 'Attending?' };
  Object.defineProperty(Array.prototype, '0', { get() {
    hits++;
    return question;
  }, set() {
    hits++;
  }, configurable: true });
  let answers;
  try {
    // eslint-disable-next-line no-sparse-arrays
    answers = [questions([null, question], { questions: [, question] }), items(['One'], { items: [, 'Two'] }),
      items(MARKED(), { ...LIST, items: MARKED() }), sameData([1], [1])];
  } finally {
    delete Array.prototype[0];
  }
  equal(JSON.stringify(answers), '[false,false,true,true]');
  equal(hits, 0);
});

test('review repros: live Boolean and String members, getters behind boundSlots, identity, holes, a bad length', () => {
  equal(swapped(globalThis, 'Boolean', () => true, () => submit('', {})), false);
  equal(swapped(String.prototype, 'replace', function () {
    return this;
  }, () => items(['a  b'], LIST)), false);
  let hits = 0;
  const title = { get() {
    hits++;
    return 'X';
  }, enumerable: true };
  const form = (binding) => Object.defineProperty({ type: 'form', binding }, 'title', title);
  equal(boundCollectionEdit(form({ field: 'intro' }), ['intro']), false);
  equal(boundCollectionEdit({ type: 'form', binding: Object.defineProperty({}, 'field', title) }, ['intro']), false);
  equal(hits, 0);
  const a = { id: 'a' }, { proxy: revoked, revoke } = Proxy.revocable({}, {});
  a.self = a;
  revoke();
  refuses(() => sameData(a, a));
  refuses(() => sameData(revoked, revoked));
  refuses(() => sameData([revoked], [revoked]));
  equal(sameData(Array(1), []), false);
  // eslint-disable-next-line no-sparse-arrays
  equal(sameData([, 1], [, 1]), false);
  const shared = { list: [1, { b: 2 }] };
  equal(sameData(shared, shared), true);
  const liar = (value) => new Proxy([''], { getOwnPropertyDescriptor(target, key) {
    const entry = Reflect.getOwnPropertyDescriptor(target, key);
    return key === 'length' ? { ...entry, value } : entry;
  } });
  for (const length of [-1, 0.5, 2 ** 53]) {
    refuses(() => items(liar(length), { items: [] }));
    refuses(() => sameData(liar(length), ['']));
  }
});

test('data is the same or not by its content, and items, questions and a submit keep what they had', () => {
  const answers = [
    sameData({ a: 1 }, { a: 2 }), sameData({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }),
    sameData([1, 2], [2, 1]), sameData({ __proto__: null, a: 1 }, { a: 1 }),
    items(['One', 'Two'], LIST), items(MARKED(), LIST), items(MARKED(), { ...LIST, items: MARKED() }),
    questions([{ label: 'Joining?' }], { questions: [{ label: 'Attending?' }] }),
    questions([{ label: 'Joining?', id: 'x' }], { questions: [{ label: 'Attending?' }] }),
    submit({ label: 'Save' }, { submit: { label: 'Send', href: '/a' } }),
  ];
  const expected = [false, true, false, false, true, false, true, true, false, false];
  equal(JSON.stringify(answers), JSON.stringify(expected));
});

test('a list refuses a start too large to count from and an order that is no boolean', () => {
  equal(COLLECTION_FIELDS.list.start(2 ** 60), false);
  equal(COLLECTION_FIELDS.list.ordered('yes'), false);
});
