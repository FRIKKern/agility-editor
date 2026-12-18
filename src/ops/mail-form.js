// A form in Email: its words (form-words.js) as paragraphs, then a prompt to open the page, linked when the form or
// the page has a public HTTP(S) destination. The content is read as own enumerable data, each of its fields once per
// call: no getter, prototype or trap supplies words or a link, and a proxy whose trap throws or that was revoked is
// no data. Every built-in is taken at load, so a page that replaces one later cannot change what the email says, and
// an email form past 1,000,000 characters (a list shared by many questions) is refused with a fresh RangeError.
import { formWords } from '../model/form-words.js';

/** The page prompt shared by HTML and plain-text email. */
export const FORM_NOTE = 'Open the page to see this form.';

// Taken once, so a page that replaces one cannot change what a form says or where it links.
const getOwn = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn, define = Object.defineProperty;
const apply = Reflect.apply, exec = RegExp.prototype.exec, SavedURL = URL, canParse = URL.canParse;
const charCode = String.prototype.charCodeAt, sliceText = String.prototype.slice;
const wellFormed = String.prototype.toWellFormed, SavedRangeError = RangeError;

/** The most characters one call writes. */
export const FORM_BUDGET = 1_000_000;
// The form fields formWords reads; its type is always 'form' here.
const CONTENT_KEYS = ['title', 'intro', 'text', 'description', 'questions', 'submit', 'href'];
// Web's action rule for a link (page-url.js), less every link that is not HTTP(S) or has a bidi control.
const UNSAFE = /[\s\\\p{Cc}]/u, HTTP = /^https?:\/\/[^/]/i, BIDI = /\p{Bidi_Control}/u, ASKS = /[?:]$/;

/** Whether `re` matches `text`, by the taken exec. @param {RegExp} re @param {string} text */
const test = (re, text) => apply(exec, re, [text]) !== null;

/** Defines `key` on `target` as data: no setter on a prototype runs. @param {object} target
 * @param {PropertyKey} key @param {unknown} value */
function put(target, key, value) {
  const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  define(target, key, /** @type {PropertyDescriptor} */ (entry));
}

/** A fresh budget for one call, with no prototype. @returns {{ left: number }} */
const budgetOf = () => /** @type {{ left: number }} */ ({ __proto__: null, left: FORM_BUDGET });

/** Takes `size` characters from the call's budget, or refuses. @param {{ left: number }} budget @param {number} size */
function spend(budget, size) {
  budget.left -= size;
  if (budget.left < 0) throw new SavedRangeError(`An email form is past ${FORM_BUDGET} characters`);
}

/**
 * `content` as a form with no prototype: its own enumerable data at each key formWords reads, each described once.
 * A getter, a hidden or inherited field gives nothing, and a trap that throws (or a revoked proxy) leaves no data.
 * @param {unknown} content @returns {Record<string, unknown>}
 */
function formOf(content) {
  /** @type {Record<string, unknown>} */ const form = { __proto__: null };
  if ((typeof content === 'object' && content !== null) || typeof content === 'function') {
    /** @type {(PropertyDescriptor | undefined)[]} */ const props = [];
    try {
      for (let i = 0; i < CONTENT_KEYS.length; i += 1) put(props, i, getOwn(content, CONTENT_KEYS[i]));
    } catch {
      put(form, 'type', 'form');
      return form;
    }
    for (let i = 0; i < CONTENT_KEYS.length; i += 1) {
      const prop = props[i];
      if (prop && hasOwn(prop, 'value') && prop.enumerable === true) put(form, CONTENT_KEYS[i], prop.value);
    }
  }
  put(form, 'type', 'form');
  return form;
}

/** `value` when it is an HTTP(S) link a reader may follow from an email, else ''. @param {unknown} value */
function pageLink(value) {
  if (typeof value !== 'string' || test(UNSAFE, value) || !test(HTTP, value) || test(BIDI, value)) return '';
  return apply(canParse, SavedURL, [value]) === true ? value : '';
}

/** Existing drafts may specify the public destination on the form. @param {unknown} pageUrl @param {string} href */
const formPage = (pageUrl, href) => pageLink(pageUrl) || pageLink(href);

/** The entity `escape` (mail-markup.js) writes for a character code, or ''. @param {number} code */
function entity(code) {
  switch (code) {
    case 0x3c: return '&lt;';
    case 0x3e: return '&gt;';
    case 0x26: return '&amp;';
    case 0x22: return '&quot;';
    case 0x27: return '&#39;';
    case 0x0d: return '&#13;';
    default: return '';
  }
}

/** `value` as mail-markup.js escapes it, by taken built-ins only; the caller has spent its length, so each
 * entity spends what it adds. @param {string} value @param {{ left: number }} budget */
function escape(value, budget) {
  const text = apply(wellFormed, value, []);
  let out = '', from = 0;
  for (let at = 0; at < text.length; at += 1) {
    const ref = entity(apply(charCode, text, [at]));
    if (!ref) continue;
    spend(budget, ref.length - 1);
    out = out + apply(sliceText, text, [from, at]) + ref;
    from = at + 1;
  }
  return out + apply(sliceText, text, [from]);
}

/** @param {string} tag @param {string} text @param {{ left: number }} budget */
function element(tag, text, budget) {
  spend(budget, text.length + 2 * tag.length + 15);
  return `<${tag} dir="auto">${escape(text, budget)}</${tag}>`;
}

/** The form's words, each field a line, within `budget`. @param {Record<string, unknown>} content
 * @param {unknown} pageUrl @param {{ left: number }} budget */
function wordsOf(content, pageUrl, budget) {
  const form = /** @type {NonNullable<ReturnType<typeof formWords>>} */ (formWords(formOf(content)));
  const list = form.fields, title = form.title, intro = form.intro, href = formPage(pageUrl, form.href);
  spend(budget, title.length + intro.length + href.length);
  /** @type {string[]} */ const fields = [];
  for (let i = 0; i < list.length; i += 1) {
    const field = list[i], label = field.label, value = field.value;
    const line = `${label}${test(ASKS, label) ? '' : ':'} ${value}`;
    spend(budget, line.length);
    put(fields, i, line);
  }
  return { title, intro, fields, href };
}

/**
 * The words and public destination of a form in the two parts of an email.
 * @param {Record<string, unknown>} content @param {unknown} [pageUrl]
 */
export function mailFormWords(content, pageUrl) {
  return wordsOf(content, pageUrl, budgetOf());
}

/** @param {Record<string, unknown>} content @param {unknown} [pageUrl] */
export function mailForm(content, pageUrl) {
  const budget = budgetOf();
  const { title, intro, fields, href } = mailFormWords(content, pageUrl);
  let html = (title ? element('h3', title, budget) : '') + (intro ? element('p', intro, budget) : '');
  for (let i = 0; i < fields.length; i += 1) html += element('p', fields[i], budget);
  if (!href) return html + element('p', FORM_NOTE, budget);
  spend(budget, href.length + FORM_NOTE.length + 26);
  return `${html}<a href="${escape(href, budget)}" dir="auto">${FORM_NOTE}</a>`;
}

/**
 * The Email difference uses the same destination check as the markup.
 * @param {Record<string, unknown>} content @param {unknown} [pageUrl]
 */
export function formSummaryNote(content, pageUrl) {
  const form = /** @type {NonNullable<ReturnType<typeof formWords>>} */ (formWords(formOf(content)));
  return formPage(pageUrl, form.href)
    ? 'The form is shown as a summary with a link to the page.'
    : 'The form is left out of the email. Readers need to open the page to see it.';
}
