// A form in Email: the words form-words.js shows for it, then a prompt to open the page, linked to an HTTP(S) page.
// One reader per call describes each object and key once, as own enumerable data: no getter, prototype or trap
// supplies words, a throwing trap is no data, and a list is its own items 0 to 65535. Built-ins are taken at load.
// A call visits at most 1,000,000 values and writes at most 1,000,000 characters, or throws a fresh RangeError.
import { EMPTY_VALUE } from '../model/form-words.js';

/** The page prompt shared by HTML and plain-text email. */
export const FORM_NOTE = 'Open the page to see this form.';
export const FORM_BUDGET = 1_000_000;

const getOwn = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn, define = Object.defineProperty;
const isArray = Array.isArray, safeInteger = Number.isSafeInteger, finite = Number.isFinite, toText = String;
const apply = Reflect.apply, exec = RegExp.prototype.exec, SavedURL = URL, canParse = URL.canParse;
const charCode = String.prototype.charCodeAt, sliceText = String.prototype.slice;
const wellFormed = String.prototype.toWellFormed, SavedRangeError = RangeError;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;

// form-words.js's word rule, and Web's action rule for a link, HTTP(S) only and with no bidi control.
const VISIBLE = /[^\s\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}\p{Mark}⠀]/u;
const BIDI_CHAR = /^\p{Bidi_Control}$/u, GAP = /^[\s\p{Cc}]$/u, ASKS = /[?:]$/;
const UNSAFE = /[\s\\\p{Cc}]/u, HTTP = /^https?:\/\/[^/]/i, BIDI = /\p{Bidi_Control}/u;
const INTRO_KEYS = ['intro', 'text', 'description'], LABEL_KEYS = ['prompt', 'label', 'question'];
const OPEN = ' dir="auto">', LINK_OPEN = '<a href="', LINK_CLOSE = `"${OPEN}${FORM_NOTE}</a>`;

/** @typedef {{ chars: number, steps: number, reads: Map<object, Map<PropertyKey, any>>, words: Map<string, string>,
 * lists: Map<unknown, unknown[]> }} Call */

/** @returns {Call} */
const callOf = () => /** @type {Call} */ ({ __proto__: null, chars: FORM_BUDGET, steps: FORM_BUDGET,
  reads: new SavedMap(), words: new SavedMap(), lists: new SavedMap() });

/** @param {Call} call @param {number} chars @param {number} steps */
function spend(call, chars, steps) {
  call.chars -= chars;
  call.steps -= steps;
  if (call.chars < 0 || call.steps < 0) throw new SavedRangeError(`Email form past ${FORM_BUDGET} chars or values`);
}

/** @param {RegExp} re @param {string} text */
const test = (re, text) => apply(exec, re, [text]) !== null;

/** @param {object} target @param {PropertyKey} key @param {unknown} value */
function put(target, key, value) {
  define(target, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true,
    enumerable: true, configurable: true }));
}

/** @param {unknown} value @returns {value is object} */
const isObject = (value) => (typeof value === 'object' && value !== null) || typeof value === 'function';

/** An object that is no list; a revoked proxy is neither. @param {unknown} value */
function isRecord(value) {
  try {
    return typeof value === 'object' && value !== null && !isArray(value);
  } catch {
    return false;
  }
}

/** The own descriptor at `key`, described once per call; null when a trap threw. @param {Call} call
 * @param {object} value @param {PropertyKey} key */
function described(call, value, key) {
  let props = apply(mapGet, call.reads, [value]);
  if (!props) apply(mapSet, call.reads, [value, props = new SavedMap()]);
  if (!apply(mapHas, props, [key])) {
    spend(call, 0, 1);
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

/** The own enumerable data at `key`, or undefined. @param {Call} call @param {unknown} value @param {string} key */
function own(call, value, key) {
  if (!isObject(value)) return undefined;
  const prop = described(call, value, key);
  return prop && hasOwn(prop, 'value') && prop.enumerable === true ? prop.value : undefined;
}

/** A list's own enumerable items in index order, walked once per call; none when its own length is not 0 to 65535.
 * @param {Call} call @param {unknown} list @returns {unknown[]} */
function itemsOf(call, list) {
  const known = apply(mapGet, call.lists, [list]);
  if (known) return known;
  /** @type {unknown[]} */ const out = [];
  if (isObject(list)) apply(mapSet, call.lists, [list, out]);
  try {
    if (!isArray(list)) return out;
  } catch {
    return out;
  }
  const prop = described(call, /** @type {object} */ (list), 'length');
  const length = prop && hasOwn(prop, 'value') ? prop.value : -1;
  if (typeof length !== 'number' || !safeInteger(length) || length < 0 || length > 65535) return out;
  for (let index = 0; index < length; index += 1) {
    const each = described(call, /** @type {object} */ (list), index);
    if (each && hasOwn(each, 'value') && each.enumerable === true) put(out, out.length, each.value);
  }
  return out;
}

/** A value's words, cleaned as form-words.js cleans them, each text once per call. @param {Call} call
 * @param {unknown} value @returns {string} */
function words(call, value) {
  if (typeof value !== 'string') return '';
  const known = apply(mapGet, call.words, [value]);
  if (known !== undefined) return known;
  let out = '', gap = false;
  if (test(VISIBLE, value)) {
    for (let at = 0; at < value.length;) {
      const high = apply(charCode, value, [at]), low = apply(charCode, value, [at + 1]);
      const size = high >= 0xd800 && high <= 0xdbff && low >= 0xdc00 && low <= 0xdfff ? 2 : 1;
      const point = apply(sliceText, value, [at, at + size]);
      at += size;
      if (test(BIDI_CHAR, point)) continue;
      if (test(GAP, point)) gap = out !== '';
      else {
        out = gap ? `${out} ${point}` : out + point;
        gap = false;
      }
    }
  }
  apply(mapSet, call.words, [value, out]);
  return out;
}

/** The first of `keys` on `value` with visible words, else the first key's. @param {Call} call @param {unknown} value
 * @param {readonly string[]} keys */
function firstWords(call, value, keys) {
  /** @type {unknown[]} */ const values = [];
  for (let i = 0; i < keys.length; i += 1) put(values, i, own(call, value, keys[i]));
  for (let i = 0; i < keys.length; i += 1) if (words(call, values[i])) return words(call, values[i]);
  return words(call, values[0]);
}

/** @param {Call} call @param {unknown} value */
function scalar(call, value) {
  if (typeof value === 'number' && finite(value)) return toText(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return words(call, value);
}

/** A question's choices as one line, its characters spent as it grows. @param {Call} call
 * @param {object} question */
function choices(call, question) {
  if (own(call, question, 'type') === 'yesno') {
    spend(call, 8, 0);
    return 'Yes / No';
  }
  const items = itemsOf(call, own(call, question, 'options'));
  let line = '';
  for (let i = 0; i < items.length; i += 1) {
    const option = items[i], record = isRecord(option);
    const label = record ? own(call, option, 'label') : option;
    const said = scalar(call, label ?? (record ? own(call, option, 'value') : undefined));
    spend(call, said && line ? said.length + 3 : said.length, 1);
    if (said) line = line ? `${line} / ${said}` : said;
  }
  return line;
}

/** `value` when it is an HTTP(S) link a reader may follow from an email, else ''. @param {unknown} value */
function pageLink(value) {
  if (typeof value !== 'string' || test(UNSAFE, value) || !test(HTTP, value) || test(BIDI, value)) return '';
  return apply(canParse, SavedURL, [value]) === true ? value : '';
}

/** The page's link, else the form's own (its submit's, else its own href). @param {Call} call
 * @param {unknown} content @param {unknown} pageUrl */
function hrefOf(call, content, pageUrl) {
  const page = pageLink(pageUrl);
  if (page) return page;
  const submit = own(call, content, 'submit');
  return pageLink((isRecord(submit) ? own(call, submit, 'href') : undefined) ?? own(call, content, 'href'));
}

/** The form's words, each question a line, every character spent. @param {unknown} content @param {unknown} pageUrl
 * @param {Call} call */
function read(content, pageUrl, call) {
  const title = words(call, own(call, content, 'title')), intro = firstWords(call, content, INTRO_KEYS);
  spend(call, title.length + intro.length, 0);
  const items = itemsOf(call, own(call, content, 'questions'));
  /** @type {string[]} */ const fields = [];
  for (let i = 0; i < items.length; i += 1) {
    const question = items[i];
    if (!isRecord(question)) continue;
    const label = firstWords(call, question, LABEL_KEYS) || `Field ${fields.length + 1}`;
    const lead = `${label}${test(ASKS, label) ? '' : ':'} `;
    spend(call, lead.length, 1);
    let value = scalar(call, own(call, question, 'value')) || words(call, own(call, question, 'placeholder'));
    if (value) spend(call, value.length, 0);
    else if (!(value = choices(call, /** @type {object} */ (question)))) spend(call, (value = EMPTY_VALUE).length, 0);
    put(fields, fields.length, lead + value);
  }
  const href = hrefOf(call, content, pageUrl);
  spend(call, href.length, 0);
  return { title, intro, fields, href };
}

/** `value` escaped as mail-markup.js escapes it; each entity spends what it adds. @param {string} value
 * @param {Call} call */
function escape(value, call) {
  const text = apply(wellFormed, value, []);
  let out = '', from = 0;
  for (let at = 0; at < text.length; at += 1) {
    const code = apply(charCode, text, [at]);
    const ref = code === 0x3c ? '&lt;' : code === 0x3e ? '&gt;' : code === 0x26 ? '&amp;' : code === 0x22 ? '&quot;'
      : code === 0x27 ? '&#39;' : code === 0x0d ? '&#13;' : '';
    if (!ref) continue;
    spend(call, ref.length - 1, 0);
    out = out + apply(sliceText, text, [from, at]) + ref;
    from = at + 1;
  }
  return out + apply(sliceText, text, [from]);
}

/** An element around words already spent; its markup is spent here. @param {string} tag @param {string} text
 * @param {Call} call */
function element(tag, text, call) {
  const open = `<${tag}${OPEN}`, close = `</${tag}>`;
  spend(call, open.length + close.length, 0);
  return open + escape(text, call) + close;
}

/**
 * The words and public destination of a form in the two parts of an email.
 * @param {Record<string, unknown>} content @param {unknown} [pageUrl]
 */
export function mailFormWords(content, pageUrl) {
  return read(content, pageUrl, callOf());
}

/** @param {Record<string, unknown>} content @param {unknown} [pageUrl] */
export function mailForm(content, pageUrl) {
  const call = callOf(), { title, intro, fields, href } = read(content, pageUrl, call);
  let html = (title ? element('h3', title, call) : '') + (intro ? element('p', intro, call) : '');
  for (let i = 0; i < fields.length; i += 1) html += element('p', fields[i], call);
  if (href) {
    spend(call, LINK_OPEN.length + LINK_CLOSE.length, 0);
    return html + LINK_OPEN + escape(href, call) + LINK_CLOSE;
  }
  spend(call, FORM_NOTE.length, 0);
  return html + element('p', FORM_NOTE, call);
}

/**
 * The Email difference uses the same destination check as the markup.
 * @param {Record<string, unknown>} content @param {unknown} [pageUrl]
 */
export function formSummaryNote(content, pageUrl) {
  return hrefOf(callOf(), content, pageUrl)
    ? 'The form is shown as a summary with a link to the page.'
    : 'The form is left out of the email. Readers need to open the page to see it.';
}
