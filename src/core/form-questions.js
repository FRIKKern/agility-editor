// A form's questions put in another order, some taken out and new ones added, as the form inspector does it.
import { formQuestions } from '../model/form-words.js';

/** An id for a new question. Answers are kept by it, so it is never one that this form has had: not of a question
 * taken out before, here or by somebody else, which nobody can count. @param {string} form the block's id */
export const questionId = (form) => `${form}-question-${Math.random().toString(36).slice(2).padEnd(10, '0')}`;

/** `list` with its questions in `order`: each by its index in the list, or a new one. What is no question keeps its
 * place. @param {readonly unknown[]} list @param {readonly (number | object)[]} order @returns {unknown[]} */
export function arrangeQuestions(list, order) {
  const asked = new Set(formQuestions({ questions: list }).map(({ index }) => index));
  const rest = order.map((each) => typeof each === 'number' ? list[each] : each);
  const kept = list.flatMap((item, i) => !asked.has(i) ? [item] : rest.length ? [rest.shift()] : []);
  return [...kept, ...rest];
}
