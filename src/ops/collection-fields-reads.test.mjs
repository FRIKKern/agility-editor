import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { COLLECTION_FIELDS, boundCollectionEdit, sameData } from './collection-fields.js';

const { items } = COLLECTION_FIELDS.list;
const { questions, submit } = COLLECTION_FIELDS.form;
const LIST = { type: 'list', id: 'steps', items: [] };
const MARKED = () => [{ text: 'Old', marks: ['strong'] }];
const BOOM = { forged: true };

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
