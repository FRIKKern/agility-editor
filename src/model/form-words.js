// What every surface shows for a form block, read in one place so Web, the live page, Email and Terminal cannot
// drift (decision 0008, Stage 1): the form's own title and intro when it has them, one row per question (its
// prompt, then its value, placeholder or choices, else a dash), and its submit action with a safe destination.
// A form cannot run in mail or a terminal, so those surfaces show this summary; no surface shows the block's id.
// Forms, questions, lists, options and submits are read as own enumerable data, each field once per call: no getter,
// prototype or trap supplies words or a link, a hole is no question, a hostile proxy is no data, and no replaceable
// array built-in runs.
import { boundSlots } from './bound-display.js';
import { cleanWords } from './block-words.js';
import { isContactUrl, safeActionUrl } from './page-url.js';

/** @typedef {{ label: string, value: string }} FormField */
/** @typedef {{ title: string, intro: string, fields: FormField[], submit: string, href: string }} FormWords */

// Taken once, so a page that replaces one cannot change what a form says or where it submits.
const getOwn = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn, define = Object.defineProperty;
const isArray = Array.isArray, safeInteger = Number.isSafeInteger, finite = Number.isFinite, toText = String;

/** What a question with no value, placeholder or choices shows: nothing is filled in yet. */
export const EMPTY_VALUE = '—';
/** The name of a form with no title of its own. */
export const FORM_NAME = 'Form';
const SUBMIT = 'Submit';
export const FORM_INTRO_KEYS = /** @type {const} */ (['intro', 'text', 'description']);
export const FORM_LABEL_KEYS = /** @type {const} */ (['prompt', 'label', 'question']);
// The fields formWords reads, each once: a form's, a question's, a submit's and an option's.
const FORM_KEYS = ['type', 'title', 'intro', 'text', 'description', 'questions', 'submit', 'href'];
const QUESTION_KEYS = ['prompt', 'label', 'question', 'value', 'placeholder', 'type', 'options'];
const SUBMIT_KEYS = ['label', 'href'], OPTION_KEYS = ['label', 'value'];

/** @param {unknown} value @returns {value is object} */
const isObject = (value) => value !== null && typeof value === 'object';

/** An object that is no list; a revoked proxy is neither. @param {unknown} value @returns {value is object} */
function isRecord(value) {
  try {
    return isObject(value) && !isArray(value);
  } catch {
    return false;
  }
}

/** Puts `value` last in `list` as data: no Array.prototype setter runs. @param {unknown[]} list @param {unknown} value
 */
function put(list, value) {
  const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  define(list, list.length, /** @type {PropertyDescriptor} */ (entry));
}

/** The own enumerable data value at `key`, or undefined: no getter, prototype or throwing trap supplies one.
 * @param {unknown} value @param {PropertyKey} key @returns {any} */
function own(value, key) {
  if (!isObject(value)) return undefined;
  try {
    const prop = getOwn(value, key);
    return prop !== undefined && hasOwn(prop, 'value') && prop.enumerable === true ? prop.value : undefined;
  } catch {
    return undefined;
  }
}

/** A record's own data at each of `keys`, each read once, in a record with no prototype; a non-record has none.
 * @param {unknown} value @param {readonly string[]} keys @returns {Record<string, any>} */
function fieldsOf(value, keys) {
  /** @type {Record<string, any>} */ const out = { __proto__: null };
  const record = isRecord(value);
  for (let i = 0; i < keys.length; i += 1) out[keys[i]] = record ? own(value, keys[i]) : undefined;
  return out;
}

/** A list's own items with their indexes, in index order: a hole, an accessor and Array.prototype give none, and a
 * list whose length is not one, or that a trap makes unreadable, has none. @param {unknown} list
 * @returns {{ item: unknown, index: number }[]} */
function itemsOf(list) {
  /** @type {{ item: unknown, index: number }[]} */ const out = [];
  let length;
  try {
    if (!isArray(list)) return out;
    const prop = getOwn(list, 'length');
    length = prop !== undefined && hasOwn(prop, 'value') ? prop.value : -1;
  } catch {
    return out;
  }
  if (typeof length !== 'number' || !safeInteger(length) || length < 0 || length > 0xffffffff) return out;
  for (let index = 0; index < length; index += 1) {
    let prop;
    try {
      prop = getOwn(list, index);
    } catch {
      continue;
    }
    if (prop !== undefined && hasOwn(prop, 'value') && prop.enumerable === true) put(out, { item: prop.value, index });
  }
  return out;
}

/** The first of `keys` whose own words are visible, else `fallback`. @param {Record<string, any>} fields
 * @param {readonly string[]} keys @param {string} fallback */
function wordsKey(fields, keys, fallback) {
  for (let i = 0; i < keys.length; i += 1) if (cleanWords(fields[keys[i]])) return keys[i];
  return fallback;
}

/** @param {unknown} form */
export const formIntroKey = (form) => wordsKey(fieldsOf(form, FORM_INTRO_KEYS), FORM_INTRO_KEYS, 'intro');

/** @param {unknown} question */
export const formLabelKey = (question) => wordsKey(fieldsOf(question, FORM_LABEL_KEYS), FORM_LABEL_KEYS, 'prompt');

/** The records in a question list, with their indexes in it. @param {unknown} list */
function questionsIn(list) {
  const items = itemsOf(list);
  /** @type {{ question: Record<string, unknown>, index: number }[]} */ const out = [];
  for (let i = 0; i < items.length; i += 1) {
    const { item, index } = items[i];
    if (isRecord(item)) put(out, { question: /** @type {Record<string, unknown>} */ (item), index });
  }
  return out;
}

/** Questions with their indexes in the stored array. @param {unknown} form */
export const formQuestions = (form) => questionsIn(own(form, 'questions'));

/** The intro editor owns all three aliases, including the text slot that a binding can fill. */
export function formIntroBound(/** @type {import('./binding.js').BindingBlock} */ block) {
  return boundSlots(block, ['text']).has('text');
}

/** @param {unknown} value */
function scalar(value) {
  if (typeof value === 'number' && finite(value)) return toText(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return cleanWords(value);
}

/** A question's choices as one line: yes or no, or its options. @param {Record<string, any>} question */
function choices({ type, options }) {
  if (type === 'yesno') return 'Yes / No';
  const items = itemsOf(options);
  let line = '';
  for (let i = 0; i < items.length; i += 1) {
    const option = items[i].item;
    const { label, value } = isRecord(option) ? fieldsOf(option, OPTION_KEYS) : { label: option, value: undefined };
    const words = scalar(label ?? value);
    if (words) line = line ? `${line} / ${words}` : words;
  }
  return line;
}

/** A submit destination a reader may follow: Web's action rule, less a bare `#` and the mail and phone links a form
 * cannot post its answers to. @param {unknown} href */
export function formHref(href) {
  const url = safeActionUrl(href);
  return url === '#' || isContactUrl(url) ? '' : url;
}

/**
 * A form's words, or null for any other block. Pass the block as the surface shows it (`displayBlock`).
 * @param {unknown} block @returns {FormWords | null}
 */
export function formWords(block) {
  const form = fieldsOf(block, FORM_KEYS);
  if (!isRecord(block) || form.type !== 'form') return null;
  const submit = isRecord(form.submit) ? fieldsOf(form.submit, SUBMIT_KEYS) : { label: form.submit, href: undefined };
  const questions = questionsIn(form.questions);
  /** @type {FormField[]} */ const fields = [];
  for (let i = 0; i < questions.length; i += 1) {
    const question = fieldsOf(questions[i].question, QUESTION_KEYS);
    put(fields, {
      label: cleanWords(question[wordsKey(question, FORM_LABEL_KEYS, 'prompt')]) || `Field ${i + 1}`,
      value: scalar(question.value) || cleanWords(question.placeholder) || choices(question) || EMPTY_VALUE,
    });
  }
  return {
    title: cleanWords(form.title),
    intro: cleanWords(form[wordsKey(form, FORM_INTRO_KEYS, 'intro')]),
    fields,
    submit: cleanWords(submit.label) || SUBMIT,
    href: formHref(submit.href ?? form.href),
  };
}

/** A form's title, with a fallback for editor labels. @param {unknown} block @param {string} [fallback] */
export function formName(block, fallback = FORM_NAME) {
  return formWords(block)?.title || fallback;
}
