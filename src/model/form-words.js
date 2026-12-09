// What every surface shows for a form block, read in one place so Web, the live page, Email and Terminal cannot
// drift (decision 0008, Stage 1): the form's own title and intro when it has them, one row per question (its
// prompt, then its value, placeholder or choices, else a dash), and its submit action with a safe destination.
// A form cannot run in mail or a terminal, so those surfaces show this summary; no surface shows the block's id.
import { isRecord } from './binding.js';
import { boundSlots } from './bound-display.js';
import { hasText } from './block-words.js';
import { safeActionUrl } from './page-url.js';

/** @typedef {{ label: string, value: string }} FormField */
/** @typedef {{ title: string, intro: string, fields: FormField[], submit: string, href: string }} FormWords */

/** What a question with no value, placeholder or choices shows: nothing is filled in yet. */
export const EMPTY_VALUE = '—';
/** The name of a form with no title of its own. */
export const FORM_NAME = 'Form';
const SUBMIT = 'Submit';
export const FORM_INTRO_KEYS = /** @type {const} */ (['intro', 'text', 'description']);
export const FORM_LABEL_KEYS = /** @type {const} */ (['prompt', 'label', 'question']);

/** @param {unknown} value */
export const cleanFormWords = (value) => hasText(value)
  ? value.replace(/[\s\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim() : '';

/** @param {Record<string, unknown>} form */
export const formIntroKey = (form) => FORM_INTRO_KEYS.find((key) => cleanFormWords(form[key])) ?? 'intro';

/** @param {Record<string, unknown>} question */
export const formLabelKey = (question) => FORM_LABEL_KEYS.find((key) => cleanFormWords(question[key])) ?? 'prompt';

/** Questions with their indexes in the stored array. @param {Record<string, unknown>} form */
export function formQuestions(form) {
  return (Array.isArray(form.questions) ? form.questions : [])
    .flatMap((question, index) => isRecord(question) ? [{ question, index }] : []);
}

/** The intro editor owns all three aliases, including the text slot that a binding can fill. */
export function formIntroBound(/** @type {import('./binding.js').BindingBlock} */ block) {
  return boundSlots(block, ['text']).has('text');
}

/** @param {unknown} value */
function scalar(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return cleanFormWords(value);
}

/** A question's choices as one line: yes or no, or its options. @param {Record<string, unknown>} question */
function choices({ type, options }) {
  if (type === 'yesno') return 'Yes / No';
  const list = Array.isArray(options) ? options : [];
  return list.map((option) => scalar(isRecord(option) ? option.label ?? option.value : option))
    .filter(Boolean).join(' / ');
}

/** A submit destination a reader may follow: Web's action rule, less a bare `#`. @param {unknown} href */
export function formHref(href) {
  const url = safeActionUrl(href);
  return url === '#' ? '' : url;
}

/**
 * A form's words, or null for any other block. Pass the block as the surface shows it (`displayBlock`).
 * @param {unknown} block @returns {FormWords | null}
 */
export function formWords(block) {
  if (!isRecord(block) || block.type !== 'form') return null;
  const submit = isRecord(block.submit) ? block.submit : { label: block.submit };
  return {
    title: cleanFormWords(block.title),
    intro: cleanFormWords(block[formIntroKey(block)]),
    fields: formQuestions(block).map(({ question }, index) => ({
      label: cleanFormWords(question[formLabelKey(question)]) || `Field ${index + 1}`,
      value: scalar(question.value) || cleanFormWords(question.placeholder) || choices(question) || EMPTY_VALUE,
    })),
    submit: cleanFormWords(submit.label) || SUBMIT,
    href: formHref(submit.href ?? block.href),
  };
}

/** A form's title, with a fallback for editor labels. @param {unknown} block @param {string} [fallback] */
export function formName(block, fallback = FORM_NAME) {
  return formWords(block)?.title || fallback;
}
