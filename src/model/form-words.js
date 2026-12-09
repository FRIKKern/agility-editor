// What every surface shows for a form block, read in one place so Web, the live page, Email and Terminal cannot
// drift (decision 0008, Stage 1): the form's own title and intro when it has them, one row per question (its
// prompt, then its value, placeholder or choices, else a dash), and its submit action with a safe destination.
// A form cannot run in mail or a terminal, so those surfaces show this summary; no surface shows the block's id.
import { isRecord } from './binding.js';
import { hasText } from './block-words.js';
import { safeActionUrl } from './page-url.js';

/** @typedef {{ label: string, value: string }} FormField */
/** @typedef {{ title: string, intro: string, fields: FormField[], submit: string, href: string }} FormWords */

/** What a question with no value, placeholder or choices shows: nothing is filled in yet. */
export const EMPTY_VALUE = '—';
/** The name of a form with no title of its own. */
export const FORM_NAME = 'Form';
const SUBMIT = 'Submit';

/** @param {unknown} value */
const words = (value) => typeof value === 'string' && hasText(value) ? value.replace(/\s+/g, ' ').trim() : '';

/** @param {unknown} value */
function scalar(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return words(value);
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
  const questions = Array.isArray(block.questions) ? block.questions.filter(isRecord) : [];
  return {
    title: words(block.title),
    intro: [block.intro, block.text, block.description].map(words).find(Boolean) ?? '',
    fields: questions.map((question, index) => ({
      label: [question.prompt, question.label, question.question].map(words).find(Boolean) ?? `Field ${index + 1}`,
      value: scalar(question.value) || words(question.placeholder) || choices(question) || EMPTY_VALUE,
    })),
    submit: words(submit.label) || SUBMIT,
    href: formHref(submit.href ?? block.href),
  };
}

/** The form's name on the canvas and in every list: its title, else "Form". @param {unknown} block */
export function formName(block) {
  return formWords(block)?.title || FORM_NAME;
}
