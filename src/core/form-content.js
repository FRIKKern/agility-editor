import { isRecord } from '../model/binding.js';
import { cleanWords } from '../model/block-words.js';
import { displayBlock } from '../model/bound-display.js';
import { FORM_INTRO_KEYS, formIntroBound, formIntroKey, formLabelKey, formQuestions,
  formWords } from '../model/form-words.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ name: string, label: string, value: string, locked?: boolean, required?: boolean }} FormBox */

/** @param {Block} block @param {import('../model/bound-display.js').FieldTitles} fields @returns {FormBox[]} */
export function formBoxes(block, fields) {
  const form = formWords(block);
  const locked = formIntroBound(block);
  const intro = locked ? formWords(displayBlock(block, {}, fields)).intro : form.intro;
  return [
    { name: 'form-title', label: 'Title', value: form.title },
    { name: 'form-intro', label: 'Intro', value: intro, locked },
    ...formQuestions(block).flatMap(({ index, question }, position) => [
      { name: `form-label-${index}`, label: `Field ${position + 1} label`, value: form.fields[position].label,
        required: true },
      { name: `form-placeholder-${index}`, label: `Field ${position + 1} placeholder`,
        value: cleanWords(question.placeholder) },
    ]),
    { name: 'form-submit', label: 'Submit label', value: form.submit, required: true },
  ];
}

/** Only changed, cleaned words come in. Keep legacy aliases, options, values, IDs and the submit destination.
 * @param {Block} block @param {Record<string, string>} words
 */
export function formPatch(block, words) {
  /** @type {Record<string, unknown>} */ const set = {};
  if (Object.hasOwn(words, 'form-title')) set.title = words['form-title'];
  if (Object.hasOwn(words, 'form-intro') && !formIntroBound(block)) {
    const intro = words['form-intro'];
    if (intro) set[formIntroKey(block)] = intro;
    // Clear all visible aliases so a stored fallback does not reappear.
    else for (const key of FORM_INTRO_KEYS) if (cleanWords(block[key])) set[key] = '';
  }
  if (Object.hasOwn(words, 'form-submit')) {
    const label = words['form-submit'];
    set.submit = isRecord(block.submit) ? { ...block.submit, label } : label;
  }
  for (const { question, index } of formQuestions(block)) {
    const patch = {};
    if (Object.hasOwn(words, `form-label-${index}`)) patch[formLabelKey(question)] = words[`form-label-${index}`];
    if (Object.hasOwn(words, `form-placeholder-${index}`)) patch.placeholder = words[`form-placeholder-${index}`];
    if (!Object.keys(patch).length) continue;
    set.questions ??= /** @type {unknown[]} */ (block.questions).slice();
    set.questions[index] = { ...question, ...patch };
  }
  return set;
}
