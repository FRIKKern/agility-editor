// A form block as the form inspector edits it: the boxes it shows and the patch its words make.
// The block, the draft words and the field titles are read as own enumerable data only, each (object, key) once per
// call even when objects are shared, with every built-in taken at load: no getter runs, a key the value lacks never
// comes from Object.prototype, a write never meets a setter on a prototype, and a proxy trap that throws or a revoked
// proxy holds nothing and throws nothing. The form rules get a copy of that data, so they read nothing twice: each
// object is copied once per depth, so no chain in the copy reaches MAX_DEPTH, and a list's length must be a whole
// number up to MAX_ITEMS. Words are cleaned on taken built-ins, and a block that is no form has no boxes.
import { displayBlock } from '../model/bound-display.js';
import { FORM_INTRO_KEYS, formIntroBound, formIntroKey, formLabelKey, formQuestions,
  formWords } from '../model/form-words.js';

const SavedMap = Map, { get: mapGet, set: mapSet, has: mapHas } = Map.prototype;
const apply = Reflect.apply, ownKeys = Reflect.ownKeys;
const { getOwnPropertyDescriptor: describe, defineProperty, hasOwn } = Object;
const isArray = Array.isArray, isInteger = Number.isInteger;
const exec = RegExp.prototype.exec, charCode = String.prototype.charCodeAt, sliceText = String.prototype.slice;
// block-words.js's cleanWords rule, as form-words.js runs it on taken built-ins.
const VISIBLE = /[^\s\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}\p{Mark}\u2800]/u;
const BIDI = /^\p{Bidi_Control}$/u, GAP = /^[\s\p{Cc}]$/u;
const INTRO_KEYS = [FORM_INTRO_KEYS[0], FORM_INTRO_KEYS[1], FORM_INTRO_KEYS[2]];
const MAX_ITEMS = 0xffff, MAX_DEPTH = 64;

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ name: string, label: string, value: string, locked?: boolean, required?: boolean }} FormBox */
/** @typedef {{ own: Map<object, any>, copies: Map<object, Map<number, any>> }} Reads */

/** Array.isArray, taken at load; a revoked proxy is no list. @param {unknown} value */
function isList(value) {
  try {
    return isArray(value);
  } catch {
    return false;
  }
}

/** Whether a value is a revoked proxy, which is neither a list nor a record. @param {object} value */
function isRevoked(value) {
  try {
    isArray(value);
    return false;
  } catch {
    return true;
  }
}

/** Whether `re` matches `text`, by the taken exec. @param {RegExp} re @param {string} text */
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

/** @param {unknown} value @returns {value is object} */
const isObject = (value) => value !== null && typeof value === 'object';

/** Defines `value` at `key` as data, past any setter on a prototype. @param {object} target
 * @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  const slot = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  defineProperty(target, key, /** @type {PropertyDescriptor} */ (slot));
}

/** The own data value at `key`, or undefined: a getter, a hidden key (unless `hidden`, as a list's length is) or a
 * throwing trap gives none. @param {object} value @param {string | number} key @param {boolean} [hidden] */
function ownValue(value, key, hidden = false) {
  try {
    const entry = describe(value, key);
    return entry !== undefined && (hidden || entry.enumerable === true) && hasOwn(entry, 'value') ? entry.value
      : undefined;
  } catch {
    return undefined;
  }
}

/** A value's own data, described once per call: a list as an array with an own slot (maybe undefined) at each
 * index below its length, a record as a record with no prototype (with no fields when a trap throws), as form-words.js
 * reads them. Null for a primitive or a revoked proxy. @param {Reads} reads @param {unknown} value @returns {any} */
function ownOf(reads, value) {
  if (!isObject(value)) return null;
  if (apply(mapHas, reads.own, [value])) return apply(mapGet, reads.own, [value]);
  /** @type {any} */ let data = null;
  if (isList(value)) {
    const length = ownValue(value, 'length', true);
    data = [];
    if (typeof length === 'number' && isInteger(length) && length >= 0 && length <= MAX_ITEMS) {
      for (let i = 0; i < length; i += 1) put(data, i, ownValue(value, i));
    }
  } else if (!isRevoked(value)) {
    try {
      const keys = ownKeys(value);
      data = { __proto__: null };
      for (let i = 0; i < keys.length; i += 1) {
        const key = keys[i];
        if (typeof key !== 'string') continue;
        /** @type {PropertyDescriptor | undefined} */ let entry;
        try {
          entry = describe(value, key);
        } catch {
          entry = undefined;
        }
        if (entry !== undefined && entry.enumerable === true && hasOwn(entry, 'value')) put(data, key, entry.value);
      }
    } catch {
      data = { __proto__: null };
    }
  }
  apply(mapSet, reads.own, [value, data]);
  return data;
}

/** A deep copy of a value's own data, each object copied once per call and depth: an object shared at one depth
 * stays shared, a cycle unrolls to MAX_DEPTH, and an unreadable object, or one at MAX_DEPTH, is undefined.
 * @param {Reads} reads @param {unknown} value @param {number} depth @returns {any} */
function copyOf(reads, value, depth) {
  if (!isObject(value)) return value;
  if (depth >= MAX_DEPTH) return undefined;
  let byDepth = apply(mapGet, reads.copies, [value]);
  if (byDepth === undefined) apply(mapSet, reads.copies, [value, byDepth = new SavedMap()]);
  if (apply(mapHas, byDepth, [depth])) return apply(mapGet, byDepth, [depth]);
  const data = ownOf(reads, value);
  const list = isList(data), copy = !data ? undefined : list ? [] : { __proto__: null };
  apply(mapSet, byDepth, [depth, copy]);
  if (!data) return undefined;
  const keys = list ? null : ownKeys(data), count = list ? data.length : /** @type {any[]} */ (keys).length;
  for (let i = 0; i < count; i += 1) {
    const key = list ? i : /** @type {string} */ (/** @type {any[]} */ (keys)[i]);
    put(/** @type {object} */ (copy), key, copyOf(reads, data[key], depth + 1));
  }
  return copy;
}

/** The field titles' records, in order: a hole or any other item is left out, as fieldTitle reads each one's name.
 * @param {Reads} reads @param {unknown} fields @returns {any} */
function titlesOf(reads, fields) {
  const copy = isList(fields) ? copyOf(reads, fields, 0) : undefined;
  if (!copy) return undefined;
  /** @type {object[]} */ const titles = [];
  for (let i = 0; i < copy.length; i += 1) {
    if (isObject(copy[i]) && !isList(copy[i])) put(titles, titles.length, copy[i]);
  }
  return titles;
}

/** @returns {Reads} */
const newReads = () => ({ own: new SavedMap(), copies: new SavedMap() });

/** @param {Block} block @param {import('../model/bound-display.js').FieldTitles} fields
 * @param {object} [values] @returns {FormBox[]} */
export function formBoxes(block, fields, values) {
  const reads = newReads(), shown = copyOf(reads, block, 0), titles = titlesOf(reads, fields);
  /** @type {FormBox[]} */ const boxes = [];
  const form = formWords(shown);
  if (!form) return boxes;
  const locked = formIntroBound(shown);
  let intro = form.intro;
  if (locked) {
    try {
      intro = formWords(displayBlock(shown, values, titles))?.intro ?? '';
    } catch { /* a built-in the page replaced threw: the stored words */ }
  }
  put(boxes, 0, { name: 'form-title', label: 'Title', value: form.title });
  put(boxes, 1, { name: 'form-intro', label: 'Intro', value: intro, locked });
  const questions = formQuestions(shown);
  for (let position = 0; position < questions.length; position += 1) {
    const { index, question } = questions[position];
    put(boxes, boxes.length, { name: `form-label-${index}`, label: `Question ${position + 1}`,
      value: form.fields[position].label, required: true });
    put(boxes, boxes.length, { name: `form-placeholder-${index}`, label: `Question ${position + 1} example`,
      value: cleanWords(question.placeholder) });
  }
  put(boxes, boxes.length, { name: 'form-submit', label: 'Submit label', value: form.submit, required: true });
  return boxes;
}

/** A shallow copy of a record's own data (its values as stored) into a plain object, past any setter.
 * @param {Record<string, unknown> | null} data @returns {Record<string, unknown>} */
function plainCopy(data) {
  /** @type {Record<string, unknown>} */ const next = {};
  const keys = data ? ownKeys(data) : [];
  for (let i = 0; i < keys.length; i += 1) {
    const key = /** @type {string} */ (keys[i]);
    put(next, key, /** @type {Record<string, unknown>} */ (data)[key]);
  }
  return next;
}

/** Only changed, cleaned words come in. Keep legacy aliases, options, values, IDs and the submit destination.
 * @param {Block} block @param {Record<string, string>} words
 */
export function formPatch(block, words) {
  // A list is no form: its copy and own data would reach Array.prototype and Object.prototype.
  const reads = newReads(), root = isList(block) ? undefined : block, shown = copyOf(reads, root, 0);
  const stored = ownOf(reads, root), said = ownOf(reads, words);
  const has = (/** @type {string} */ key) => !isList(said) && said !== null && hasOwn(said, key);
  /** @type {Record<string, unknown>} */ const set = {};
  if (has('form-title')) put(set, 'title', said['form-title']);
  if (has('form-intro') && !formIntroBound(shown)) {
    const intro = said['form-intro'];
    if (intro) put(set, formIntroKey(shown), intro);
    // Clear all visible aliases so a stored fallback does not reappear.
    else {
      for (let i = 0; i < INTRO_KEYS.length; i += 1) {
        if (cleanWords(shown?.[INTRO_KEYS[i]])) put(set, INTRO_KEYS[i], '');
      }
    }
  }
  if (has('form-submit')) {
    const label = said['form-submit'], submit = stored?.submit;
    if (isObject(submit) && !isList(submit) && !isRevoked(submit)) {
      const next = plainCopy(ownOf(reads, submit));
      put(next, 'label', label);
      put(set, 'submit', next);
    } else put(set, 'submit', label);
  }
  const questions = formQuestions(shown), list = ownOf(reads, stored?.questions);
  /** @type {unknown[] | undefined} */ let next;
  for (let i = 0; i < questions.length; i += 1) {
    const { question, index } = questions[i];
    const label = has(`form-label-${index}`), placeholder = has(`form-placeholder-${index}`);
    if (!label && !placeholder) continue;
    if (!next) {
      next = [];
      for (let at = 0; at < list.length; at += 1) put(next, at, list[at]);
    }
    const patched = plainCopy(ownOf(reads, list[index]));
    if (label) put(patched, formLabelKey(question), said[`form-label-${index}`]);
    if (placeholder) put(patched, 'placeholder', said[`form-placeholder-${index}`]);
    put(next, index, patched);
  }
  if (next) put(set, 'questions', next);
  return set;
}
