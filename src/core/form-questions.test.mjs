import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { arrangeQuestions, questionId } from './form-questions.js';

test('questions change place, go and come, and what is no question keeps its place', () => {
  const [a, b] = [{ id: 'a' }, { id: 'b' }], c = { id: 'c', type: 'text', prompt: 'Your email' };
  const list = [null, a, 'x', b];
  deepEqual(arrangeQuestions(list, [1, 3]), list);
  deepEqual(arrangeQuestions(list, [3, 1]), [null, b, 'x', a]);
  deepEqual(arrangeQuestions(list, [3]), [null, b, 'x']);
  deepEqual(arrangeQuestions(list, [1, c, 3]), [null, a, 'x', c, b]);
  deepEqual(arrangeQuestions([], [c]), [c]);
  equal(arrangeQuestions(list, [3, 1])[1], b, 'as it is stored');
});

test('no two questions get the same id, whatever the form has had', () => {
  const ids = Array.from({ length: 1000 }, () => questionId('form'));
  equal(new Set(ids).size, 1000);
  for (const id of ids) match(id, /^form-question-[a-z\d]{10,}$/);
});
