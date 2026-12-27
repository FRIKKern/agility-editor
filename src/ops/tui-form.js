// A form in the Terminal preview (decision 0008, Stage 1): a terminal cannot fill in a Web form, so its pane lists
// what the form asks, one row per question (`label: [ value ]`, a dash for an empty row), then its submit
// label and safe destination. An empty form gives a plain prompt to open the page.
// The pane reads the form itself, by form-words.js's rules: as own enumerable data, each object and key once per
// call, with key lists of its own and every built-in taken at module load. A page that pollutes Object.prototype or
// Array.prototype, adds a getter, replaces an Array, String, RegExp, Map or URL member, or edits an exported key list
// changes no row, and a trap that throws reads as no data. A list longer than MAX_ITEMS, or a form with more than
// MAX_STEPS characters and list entries to read or MAX_CHARS to show, gives the prompt, checked as it is read.
import { choiceLine } from '../model/form-words.js';
import { CONTROLS } from './tui-cells.js';

// Taken once, so a page that replaces one later cannot change what a pane says.
const apply = Reflect.apply, getOwn = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn;
const define = Object.defineProperty, freeze = Object.freeze, isArray = Array.isArray;
const safeInteger = Number.isSafeInteger, finite = Number.isFinite, toText = String;
const exec = RegExp.prototype.exec, charCode = String.prototype.charCodeAt, sliceText = String.prototype.slice;
const SavedURL = URL, canParse = URL.canParse;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
// Copies of the patterns, made at load and never shared, so no page can set their lastIndex or members.
const SHOWN_CONTROLS = new RegExp(CONTROLS.source, CONTROLS.flags);
const UNSHOWN = /[\s\p{Cf}]/u, ASKED = /[?:]$/;
// block-words.js's cleanWords rule: words show when one character is visible; bidi controls are dropped, each run of
// whitespace and controls is one space, and the ends are trimmed.
const VISIBLE = /[^\s\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}\p{Mark}⠀]/u;
const BIDI = /^\p{Bidi_Control}$/u, GAP = /^[\s\p{Cc}]$/u;
// form-words.js's formHref rule (page-url.js's safeActionUrl, less a bare `#` and mail and phone links).
const UNSAFE_HREF = /[\s\\\p{Cc}]/u, PAGE_HREF = /^(?:#|\/(?!\/))/, CONTACT = /^(?:mailto|tel):/i;
const HTTP = /^https?:\/\/[^/]/i;
const INTRO_KEYS = freeze(['intro', 'text', 'description']), LABEL_KEYS = freeze(['prompt', 'label', 'question']);
const MAX_ITEMS = 65535, MAX_STEPS = 1_000_000, MAX_CHARS = 1_000_000;
const SUBMIT = 'Submit', OPEN_PAGE = 'Open the page to see this form.';
// Thrown inside a call when a list or the budget runs over; caught in formDetail, never seen outside it.
const OVER = freeze({ __proto__: null });

/** Each own descriptor described in one call, by object and key; null when a trap threw.
 * @typedef {Map<object, Map<PropertyKey, PropertyDescriptor | undefined | null>>} Reads */
/** @typedef {{ reads: Reads, steps: number }} Call */

/** Puts `value` last in `list` as data: no Array.prototype setter runs. @param {unknown[]} list @param {unknown} value
 */
function put(list, value) {
  define(list, list.length, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true,
    enumerable: true, configurable: true }));
}

/** Whether `re` matches `text`, by the taken exec. @param {RegExp} re @param {string} text */
const test = (re, text) => apply(exec, re, [text]) !== null;

/** Counts `count` steps of reading, and stops the call past MAX_STEPS. @param {Call} call @param {number} count */
function spend(call, count) {
  call.steps += count;
  if (call.steps > MAX_STEPS) throw OVER;
}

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

/** The own descriptor at `key`, described once per call. @param {Call} call @param {object} value
 * @param {PropertyKey} key */
function described(call, value, key) {
  let props = apply(mapGet, call.reads, [value]);
  if (!props) apply(mapSet, call.reads, [value, props = new SavedMap()]);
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
 * @param {Call} call @param {unknown} value @param {PropertyKey} key @returns {any} */
function own(call, value, key) {
  if (!isObject(value)) return undefined;
  const prop = described(call, value, key);
  return prop && hasOwn(prop, 'value') && prop.enumerable === true ? prop.value : undefined;
}

/** A list's length, 0 for no list; a list longer than MAX_ITEMS stops the call. @param {Call} call
 * @param {unknown} list */
function lengthOf(call, list) {
  try {
    if (!isArray(list)) return 0;
  } catch {
    return 0;
  }
  const prop = described(call, /** @type {unknown[]} */ (list), 'length');
  const length = prop && hasOwn(prop, 'value') ? prop.value : -1;
  if (typeof length !== 'number' || !safeInteger(length) || length < 0 || length > MAX_ITEMS) throw OVER;
  return length;
}

/** A value's words by the cleanWords rule; '' when no character is visible or the value is no text.
 * @param {Call} call @param {unknown} value @returns {string} */
function clean(call, value) {
  if (typeof value !== 'string') return '';
  spend(call, value.length);
  if (!test(VISIBLE, value)) return '';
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

/** The first visible words at one of `keys`, else ''. @param {Call} call @param {object} record
 * @param {readonly string[]} keys */
function firstWords(call, record, keys) {
  for (let i = 0; i < keys.length; i += 1) {
    const words = clean(call, own(call, record, keys[i]));
    if (words) return words;
  }
  return '';
}

/** @param {Call} call @param {unknown} value */
function scalar(call, value) {
  if (typeof value === 'number' && finite(value)) return toText(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return clean(call, value);
}

/** A question's choices and example must fit in the space left in its row.
 * @param {Call} call @param {object} question @param {number} remaining */
function choices(call, question, remaining) {
  const example = clean(call, own(call, question, 'placeholder'));
  return choiceLine(example, own(call, question, 'type') === 'yesno', (add) => {
    const options = own(call, question, 'options'), length = lengthOf(call, options);
    for (let index = 0; index < length; index += 1) {
      spend(call, 1);
      const option = own(call, options, index), record = isRecord(option);
      const label = record ? own(call, option, 'label') : option;
      add(scalar(call, label ?? (record ? own(call, option, 'value') : undefined)));
    }
  }, (chars) => {
    remaining -= chars;
    if (remaining < 0) throw OVER;
  });
}

/** A submit destination a reader may follow, else ''. @param {Call} call @param {unknown} href */
function hrefOf(call, href) {
  if (typeof href !== 'string') return '';
  spend(call, href.length);
  if (test(UNSAFE_HREF, href)) return '';
  if (test(PAGE_HREF, href)) return href === '#' ? '' : href;
  if (test(CONTACT, href) || !test(HTTP, href)) return '';
  try {
    return apply(canParse, SavedURL, [href]) ? href : '';
  } catch {
    return '';
  }
}

/** The field rows, one per question and separated by `\n`, or '' when the form asks nothing. @param {Call} call
 * @param {unknown} questions */
function fieldRows(call, questions) {
  const length = lengthOf(call, questions);
  let rows = '', count = 0;
  for (let index = 0; index < length; index += 1) {
    spend(call, 1);
    const question = own(call, questions, index);
    if (!isRecord(question)) continue;
    count += 1;
    const label = firstWords(call, question, LABEL_KEYS) || `Field ${count}`;
    const colon = test(ASKED, label) ? '' : ':';
    // Reserve the newline, label and " [  ]" before building the choices.
    const room = MAX_CHARS - rows.length - (count > 1 ? 1 : 0) - label.length - colon.length - 5;
    const value = scalar(call, own(call, question, 'value')) || choices(call, question, room);
    if (value.length > room) throw OVER;
    const row = `${label}${colon} [ ${value} ]`;
    rows = count > 1 ? `${rows}\n${row}` : row;
  }
  return rows;
}

/**
 * A form pane's detail paragraphs, or null for any other block: its intro, its field rows (one paragraph whose
 * rows are separated by `\n`, each wrapped on its own) and its submit row. Pass the block as the surface shows it.
 * @param {unknown} block @returns {string[] | null}
 */
export function formDetail(block) {
  const call = /** @type {Call} */ ({ __proto__: null, reads: new SavedMap(), steps: 0 });
  if (!isRecord(block) || own(call, block, 'type') !== 'form') return null;
  /** @type {string[]} */ const out = [];
  let intro = '', rows = '', submit = '', href = '';
  try {
    intro = firstWords(call, block, INTRO_KEYS);
    const given = own(call, block, 'submit'), record = isRecord(given);
    submit = clean(call, record ? own(call, given, 'label') : given) || SUBMIT;
    href = hrefOf(call, (record ? own(call, given, 'href') : undefined) ?? own(call, block, 'href'));
    rows = fieldRows(call, own(call, block, 'questions'));
  } catch (error) {
    if (error !== OVER) return null;
    rows = '';
  }
  if (intro) put(out, intro);
  if (!rows) {
    put(out, OPEN_PAGE);
    return out;
  }
  put(out, rows);
  // The pane cannot show format characters visibly or round-trip whitespace through wrapping and padding.
  const shown = test(SHOWN_CONTROLS, href) || test(UNSHOWN, href) ? '' : href;
  put(out, `[ ${submit} ]${shown ? ` → ${shown}` : ''}`);
  return out;
}

export const FORM_DIFFERENCE = 'The form is shown as text. Open the page to see it.';
