// A form's questions put in another order, some taken out and new ones added, as the form inspector does it.
import { formQuestions } from '../model/form-words.js';

/** A new question, for a reader to answer in words. @param {string} id @param {string} prompt
 * @param {string} placeholder */
export const textQuestion = (id, prompt, placeholder) =>
  ({ id, type: 'text', prompt, ...placeholder && { placeholder } });

/** An id for a new question, as the first one of a new form gets it (block-templates.js).
 * @param {string} form the block's id @param {readonly unknown[]} taken */
export function questionId(form, taken) {
  const id = `${form}-response`;
  let count = 1;
  while (taken.includes(count > 1 ? `${id}-${count}` : id)) count += 1;
  return count > 1 ? `${id}-${count}` : id;
}

/** `list` with its questions in `order`: each by its index in the list, or a new one. What is no question keeps its
 * place. @param {readonly unknown[]} list @param {readonly (number | object)[]} order @returns {unknown[]} */
export function arrangeQuestions(list, order) {
  const asked = new Set(formQuestions({ questions: list }).map(({ index }) => index));
  const rest = order.map((each) => typeof each === 'number' ? list[each] : each);
  const kept = list.flatMap((item, i) => !asked.has(i) ? [item] : rest.length ? [rest.shift()] : []);
  return [...kept, ...rest];
}
