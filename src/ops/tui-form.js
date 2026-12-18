// A form in the Terminal preview (decision 0008, Stage 1): a terminal cannot fill in a Web form, so its pane lists
// what the form asks, one row per question (`label: [ value ]`, a dash when nothing is filled in), then its submit
// label and safe destination. An empty form gives a plain prompt to open the page.
// The form's words (form-words.js) are read as own enumerable data, each object and key once per call, and every
// built-in the pane uses is taken at module load: a page that pollutes Object.prototype or Array.prototype, adds a
// getter, or replaces an Array, RegExp or Map member changes no row. A trap that throws reads as no form.
import { formWords } from '../model/form-words.js';
import { CONTROLS } from './tui-cells.js';

// Taken once, so a page that replaces one later cannot change what a pane says.
const apply = Reflect.apply, getOwn = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn;
const define = Object.defineProperty, isArray = Array.isArray, safeInteger = Number.isSafeInteger;
const exec = RegExp.prototype.exec;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
// Copies of the patterns, made at load and never shared, so no page can set their lastIndex or members.
const SHOWN_CONTROLS = new RegExp(CONTROLS.source, CONTROLS.flags);
const UNSHOWN = /[\s\p{Cf}]/u, ASKED = /[?:]$/;
// A pane lists at most this many questions, and its rows hold at most this many characters; past either it gives
// the prompt to open the page, so no form can make a pane build a string past what a terminal could show.
const MAX_FIELDS = 65535, MAX_CHARS = 1_000_000;
const OPEN_PAGE = 'Open the page to see this form.';

/** Each own descriptor described in one call, by object and key; null when a trap threw.
 * @typedef {Map<object, Map<PropertyKey, PropertyDescriptor | undefined | null>>} Reads */

/** Puts `value` last in `list` as data: no Array.prototype setter runs. @param {unknown[]} list @param {unknown} value
 */
function put(list, value) {
  define(list, list.length, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true,
    enumerable: true, configurable: true }));
}

/** Whether `re` matches `text`, by the taken exec: no replaceable RegExp member runs. @param {RegExp} re
 * @param {string} text */
const test = (re, text) => apply(exec, re, [text]) !== null;

/** The own descriptor at `key`, described once per call. @param {Reads} reads @param {object} value
 * @param {PropertyKey} key */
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
 * @param {Reads} reads @param {unknown} value @param {PropertyKey} key @returns {unknown} */
function own(reads, value, key) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
  const prop = described(reads, value, key);
  return prop && hasOwn(prop, 'value') && prop.enumerable === true ? prop.value : undefined;
}

/** The own words at `key`, or '' when they are no text. @param {Reads} reads @param {unknown} value
 * @param {string} key */
function words(reads, value, key) {
  const text = own(reads, value, key);
  return typeof text === 'string' ? text : '';
}

/** The field rows, one per question and separated by `\n`, or null when there are none to show: no list, an empty
 * one, one longer than MAX_FIELDS, or rows past MAX_CHARS. A hole is an empty row. @param {Reads} reads
 * @param {unknown} fields */
function fieldRows(reads, fields) {
  try {
    if (!isArray(fields)) return null;
  } catch {
    return null;
  }
  const prop = described(reads, /** @type {unknown[]} */ (fields), 'length');
  const length = prop && hasOwn(prop, 'value') ? prop.value : -1;
  if (typeof length !== 'number' || !safeInteger(length) || length <= 0 || length > MAX_FIELDS) return null;
  let rows = '', chars = 0;
  for (let index = 0; index < length; index += 1) {
    const field = own(reads, fields, index);
    let row = '';
    if (field !== null && typeof field === 'object') {
      const label = words(reads, field, 'label'), value = words(reads, field, 'value');
      const colon = test(ASKED, label) ? '' : ':';
      // The row's length is counted before it is built, so no row past the budget is ever made.
      if (chars + (index ? 1 : 0) + label.length + colon.length + value.length + 5 > MAX_CHARS) return null;
      row = `${label}${colon} [ ${value} ]`;
    }
    chars += row.length + (index ? 1 : 0);
    rows = index ? `${rows}\n${row}` : row;
  }
  return rows;
}

/**
 * A form pane's detail paragraphs, or null for any other block: its intro, its field rows (one paragraph whose
 * rows are separated by `\n`, each wrapped on its own) and its submit row. Pass the block as the surface shows it.
 * @param {unknown} block @returns {string[] | null}
 */
export function formDetail(block) {
  let form;
  try {
    form = formWords(block);
  } catch {
    return null;
  }
  if (form === null || typeof form !== 'object') return null;
  /** @type {Reads} */ const reads = new SavedMap();
  const intro = words(reads, form, 'intro'), submit = words(reads, form, 'submit'), href = words(reads, form, 'href');
  const rows = fieldRows(reads, own(reads, form, 'fields'));
  /** @type {string[]} */ const out = [];
  if (intro) put(out, intro);
  if (rows === null) {
    put(out, OPEN_PAGE);
    return out;
  }
  if (rows) put(out, rows);
  // The pane cannot show format characters visibly or round-trip whitespace through wrapping and padding.
  const shown = test(SHOWN_CONTROLS, href) || test(UNSHOWN, href) ? '' : href;
  put(out, `[ ${submit} ]${shown ? ` → ${shown}` : ''}`);
  return out;
}

export const FORM_DIFFERENCE = 'The form is shown as text. Open the page to see it.';
