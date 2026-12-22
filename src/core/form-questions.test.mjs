import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { arrangeQuestions, questionId, textQuestion } from './form-questions.js';

test('questions change place, go and come, and what is no question keeps its place', () => {
  const [a, b] = [{ id: 'a' }, { id: 'b' }], c = textQuestion('c', 'Your email', '');
  const list = [null, a, 'x', b];
  deepEqual(arrangeQuestions(list, [1, 3]), list);
  deepEqual(arrangeQuestions(list, [3, 1]), [null, b, 'x', a]);
  deepEqual(arrangeQuestions(list, [3]), [null, b, 'x']);
  deepEqual(arrangeQuestions(list, [1, c, 3]), [null, a, 'x', c, b]);
  deepEqual(arrangeQuestions([], [c]), [{ id: 'c', type: 'text', prompt: 'Your email' }]);
  equal(arrangeQuestions(list, [3, 1])[1], b, 'as it is stored');
});

test('a new question has an id that no other has', () => {
  equal(questionId('form', []), 'form-response');
  equal(questionId('form', ['form-response', undefined, 'form-response-2']), 'form-response-3');
});
