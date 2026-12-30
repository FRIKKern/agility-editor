import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { COLLECTION_FIELDS, sameData } from './collection-fields.js';

const { items } = COLLECTION_FIELDS.list;
const { questions, submit } = COLLECTION_FIELDS.form;
const LIST = { type: 'list', id: 'steps', items: [] };
const MARKED = () => [{ text: 'Old', marks: ['strong'] }];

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
