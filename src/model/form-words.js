// What every surface shows for a form block, read in one place so Web, the live page, Email and Terminal cannot
// drift (decision 0008, Stage 1): the form's own title and intro when it has them, one row per question (its
// prompt, then its value or its choices and example, else a dash), and its submit action with a safe destination.
// A form cannot run in mail or a terminal, so those surfaces show this summary; no surface shows the block's id.
// Forms, questions, lists, options and submits are read as own enumerable data, each field once per call: no getter,
// prototype or trap supplies words or a link, a hole is no question, a hostile proxy is no data, and no replaceable
// array, string or set built-in runs. An object or list met twice in one call is described once.
import { boundSlots } from './bound-display.js';
import { isContactUrl, safeActionUrl } from './page-url.js';

/** @typedef {{ label: string, value: string }} FormField */
/** @typedef {{ title: string, intro: string, fields: FormField[], submit: string, href: string }} FormWords */

// Taken once, so a page that replaces one cannot change what a form says or where it submits.
const getOwn = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn, define = Object.defineProperty;
const isArray = Array.isArray, safeInteger = Number.isSafeInteger, finite = Number.isFinite, toText = String;
const apply = Reflect.apply, exec = RegExp.prototype.exec, setHas = Set.prototype.has;
const charCode = String.prototype.charCodeAt, sliceText = String.prototype.slice;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;

/** Each own descriptor described in one call, by object and key; null when a trap threw.
 * @typedef {Map<object, Map<PropertyKey, PropertyDescriptor | undefined | null>>} Reads */

// block-words.js's cleanWords rule, run on taken built-ins only: words show when one character is visible; bidi
// controls are dropped, each run of whitespace and controls is one space, and the ends are trimmed.
const VISIBLE = /[^\s\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}\p{Mark}\u2800]/u;
const BIDI = /^\p{Bidi_Control}$/u, GAP = /^[\s\p{Cc}]$/u;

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

/** Whether `re` matches `text`, by the taken exec: no replaceable RegExp member runs. @param {RegExp} re
 * @param {string} text */
const test = (re, text) => apply(exec, re, [text]) !== null;

/** A value's words with bidi controls dropped and each run of whitespace and controls one space, trimmed; '' when
 * no character is visible or the value is no text. @param {unknown} value @returns {string} */
function cleanWords(value) {
  if (typeof value !== 'string' || !test(VISIBLE, value)) return '';
  let words = '', gap = false;
  for (let at = 0; at < value.length;) {
    const high = apply(charCode, value, [at]), low = apply(charCode, value, [at + 1]);
    const size = high >= 0xd800 && high <= 0xdbff && low >= 0xdc00 && low <= 0xdfff ? 2 : 1;
    const point = apply(sliceText, value, [at, at + size]);
    at += size;
    if (test(BIDI, point)) continue;
    if (test(GAP, point)) gap = words !== '';
    else {
      words = gap ? `${words} ${point}` : words + point;
      gap = false;
    }
  }
  return words;
}

/** The own descriptor at `key`, described once per call: a later read of the same object and key answers from
 * `reads`. @param {Reads} reads @param {object} value @param {PropertyKey} key */
function described(reads, value, key) {
  let props = apply(mapGet, reads, [value]);
  if (!props) apply(mapSet, reads, [value, props = new SavedMap()]);
  if (!apply(mapHas, props, [key])) {
    let prop;
    try {
      prop = getOwn(value, key);
    } catch {
      prop = null;
    }
    apply(mapSet, props, [key, prop]);
  }
  return apply(mapGet, props, [key]);
}

/** The own enumerable data value at `key`, or undefined: no getter, prototype or throwing trap supplies one.
 * @param {Reads} reads @param {unknown} value @param {PropertyKey} key @returns {any} */
function own(reads, value, key) {
  if (!isObject(value)) return undefined;
  const prop = described(reads, value, key);
  return prop && hasOwn(prop, 'value') && prop.enumerable === true ? prop.value : undefined;
}

/** A record's own data at each of `keys`, each read once, in a record with no prototype; a non-record has none.
 * @param {Reads} reads @param {unknown} value @param {readonly string[]} keys @returns {Record<string, any>} */
function fieldsOf(reads, value, keys) {
  /** @type {Record<string, any>} */ const out = { __proto__: null };
  const record = isRecord(value);
  for (let i = 0; i < keys.length; i += 1) out[keys[i]] = record ? own(reads, value, keys[i]) : undefined;
  return out;
}

/** A list's own items with their indexes, in index order: a hole, an accessor and Array.prototype give none, and a
 * list whose length is not one, or that a trap makes unreadable, has none. @param {Reads} reads @param {unknown} list
 * @returns {{ item: unknown, index: number }[]} */
function itemsOf(reads, list) {
  /** @type {{ item: unknown, index: number }[]} */ const out = [];
  try {
    if (!isArray(list)) return out;
  } catch {
    return out;
  }
  const prop = described(reads, /** @type {unknown[]} */ (list), 'length');
  const length = prop && hasOwn(prop, 'value') ? prop.value : -1;
  if (typeof length !== 'number' || !safeInteger(length) || length < 0 || length > 0xffffffff) return out;
  for (let index = 0; index < length; index += 1) {
    const each = described(reads, /** @type {unknown[]} */ (list), index);
    if (each && hasOwn(each, 'value') && each.enumerable === true) put(out, { item: each.value, index });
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
export const formIntroKey = (form) => wordsKey(fieldsOf(new SavedMap(), form, FORM_INTRO_KEYS), FORM_INTRO_KEYS,
  'intro');

/** @param {unknown} question */
export const formLabelKey = (question) => wordsKey(fieldsOf(new SavedMap(), question, FORM_LABEL_KEYS),
  FORM_LABEL_KEYS, 'prompt');

/** The records in a question list, with their indexes in it. @param {Reads} reads @param {unknown} list */
function questionsIn(reads, list) {
  const items = itemsOf(reads, list);
  /** @type {{ question: Record<string, unknown>, index: number }[]} */ const out = [];
  for (let i = 0; i < items.length; i += 1) {
    const { item, index } = items[i];
    if (isRecord(item)) put(out, { question: /** @type {Record<string, unknown>} */ (item), index });
  }
  return out;
}

/** Questions with their indexes in the stored array. @param {unknown} form */
export function formQuestions(form) {
  const reads = new SavedMap();
  return questionsIn(reads, own(reads, form, 'questions'));
}

/** The intro editor owns all three aliases, including the text slot that a binding can fill. */
export function formIntroBound(/** @type {import('./binding.js').BindingBlock} */ block) {
  return apply(setHas, boundSlots(block, ['text']), ['text']);
}

/** @param {unknown} value */
function scalar(value) {
  if (typeof value === 'number' && finite(value)) return toText(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return cleanWords(value);
}

/** One line for an unanswered question. Compare the cleaned example with each whole choice before joining.
 * @param {string} example @param {boolean} yesNo @param {(add: (words: string) => void) => void} readOptions
 * @param {(chars: number) => void} [spend] */
export function choiceLine(example, yesNo, readOptions, spend) {
  let line = '';
  /** @param {string} words */
  function add(words) {
    if (!words) return;
    spend?.(words.length + (line ? 3 : 0));
    if (words === example) example = '';
    line = line ? `${line} / ${words}` : words;
  }
  if (yesNo) {
    add('Yes');
    add('No');
  } else readOptions(add);
  if (!line) {
    const fallback = example || EMPTY_VALUE;
    spend?.(fallback.length);
    return fallback;
  }
  if (!example) return line;
  spend?.(example.length + 3);
  return `${line} (${example})`;
}

/** @param {Reads} reads @param {Record<string, any>} question */
function choices(reads, question) {
  return choiceLine(cleanWords(question.placeholder), question.type === 'yesno', (add) => {
    const items = itemsOf(reads, question.options);
    for (let i = 0; i < items.length; i += 1) {
      const option = items[i].item;
      const { label, value } = isRecord(option) ? fieldsOf(reads, option, OPTION_KEYS)
        : { label: option, value: undefined };
      add(scalar(label ?? value));
    }
  });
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
  const reads = new SavedMap(), form = fieldsOf(reads, block, FORM_KEYS);
  if (!isRecord(block) || form.type !== 'form') return null;
  const submit = isRecord(form.submit) ? fieldsOf(reads, form.submit, SUBMIT_KEYS)
    : { label: form.submit, href: undefined };
  const questions = questionsIn(reads, form.questions);
  /** @type {FormField[]} */ const fields = [];
  for (let i = 0; i < questions.length; i += 1) {
    const question = fieldsOf(reads, questions[i].question, QUESTION_KEYS);
    put(fields, {
      label: cleanWords(question[wordsKey(question, FORM_LABEL_KEYS, 'prompt')]) || `Field ${i + 1}`,
      value: scalar(question.value) || choices(reads, question),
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
