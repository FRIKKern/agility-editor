// Where Block content's fields keep their words: which block key each field reads and writes, what it refuses, and
// the patch-block set that writes it back. A callout's and a quote's words go through block-words.js, the reader Web,
// the live page and Terminal draw with, so an edit lands in the very key every surface (Email too) reads.
import { stepName } from '../model/block-said.js';
import { blockWords, bodyKey, hasWordSource, headingWords, paragraphWords } from '../model/block-words.js';
import { coerceFieldValue } from '../model/field-infer.js';
import { anchorOf, anchorShapeIssue } from '../model/heading-anchor.js';
import { isContactUrl, safeContactUrl } from '../model/page-url.js';
import { actionTextKey, isImageSrc } from '../ops/patch-block.js';
import { BOUND_BLOCK, ONLY_BLOCK } from '../ops/remove-block.js';

export { formBoxes, formPatch } from './form-content.js';
export { itemDraft, writeItem } from './list-content.js';

/** @typedef {import('../model/types.js').Block} Block */

// Own enumerable data only; built-ins taken at load, called through Reflect.apply; a trap gets a fresh TypeError.
const GLOBAL = globalThis;
const { apply, construct, getOwnPropertyDescriptor: describe, ownKeys, defineProperty } = Reflect;
const TypeErr = GLOBAL.TypeError, toNumber = GLOBAL.Number, toText = GLOBAL.String;
const isInteger = toNumber.isInteger, hasOwn = GLOBAL.Object.hasOwn;
const trim = toText.prototype.trim, exec = GLOBAL.RegExp.prototype.exec, has = GLOBAL.Set.prototype.has;

/** @param {string} message */ const refusal = (message) => construct(TypeErr, [message]);

/** @param {Function} fn @param {any[]} args */
function trapped(fn, args) {
  try {
    return apply(fn, undefined, args);
  } catch {
    throw refusal('Block content cannot read this record.');
  }
}

/** @param {any} target @param {PropertyKey} key @param {unknown} value */
const put = (target, key, value) => apply(defineProperty, undefined,
  [target, key, { __proto__: null, value, enumerable: true, writable: true, configurable: true }]);

/** @param {unknown} value */
const isObject = (value) => typeof value === 'object' ? value !== null : typeof value === 'function';

/** @param {PropertyDescriptor | undefined} found */
const data = (found) => found?.enumerable === true && apply(hasOwn, undefined, [found, 'value']);

/** An own enumerable data value, read once. @param {unknown} record @param {PropertyKey} key */
function own(record, key) {
  const found = isObject(record) ? trapped(describe, [record, key]) : undefined;
  return data(found) ? found.value : undefined;
}

/** Own enumerable data entries. @param {unknown} record @returns {[string, any][]} */
function entries(record) {
  const keys = isObject(record) ? trapped(ownKeys, [record]) : [], out = [];
  for (let at = 0; at < keys.length; at++) {
    const key = keys[at], found = typeof key === 'string' ? trapped(describe, [record, key]) : undefined;
    if (data(found)) put(out, out.length, [key, found.value]);
  }
  return out;
}

/** Own data, set without setters. @param {[string, unknown][][]} lists @returns {Record<string, any>} */
function record(...lists) {
  const made = {};
  for (let list = 0; list < lists.length; list++) {
    for (let at = 0; at < lists[list].length; at++) put(made, lists[list][at][0], lists[list][at][1]);
  }
  return made;
}

/** @param {RegExp} pattern @param {string} words */
const matches = (pattern, words) => apply(exec, pattern, [words]) !== null;

/** @param {unknown} value */
function text(value) {
  if (typeof value !== 'string') throw refusal('Block content needs a field’s words as a string.');
  return value;
}

/** The words a required field says when it is left empty, by field name. A field with none may be left empty. */
export const REQUIRED = /** @type {Record<string, string>} */ ({
  heading: 'Heading cannot be empty.',
  text: 'Text cannot be empty.',
  alt: 'Alt text cannot be empty.',
  label: 'Link text cannot be empty.',
  href: 'Link URL cannot be empty.',
  body: 'Body cannot be empty.',
  quote: 'Text cannot be empty.',
  metricFigure: 'Figure cannot be empty.',
  metricLabel: 'Label cannot be empty.',
});
const REQUIRED_HREF = REQUIRED.href;
export const LEVEL_ERROR = 'Level must be 1 to 6.';
export const IMAGE_URL_ERROR = 'This is not an image address the page can show. Paste one that starts with https://, '
  + 'or choose a PNG, JPEG, GIF, WebP, or AVIF image from your computer.';
export const CONTACT_ERROR = 'A mailto: link needs an email address, and a tel: link a phone number.';
export const LINK_WWW_ERROR = 'Add https:// to the start of the address.';
export const LINK_TYPO_ERROR = 'Check this address for spaces or typing mistakes.';
export const LINK_START_ERROR = 'Start the address with https://, or with # to jump to a heading on this page.';

/** The fields an edit can change without touching a block's words, as a History row names them. */
const CHANGED = /** @type {Record<string, string>} */ ({
  __proto__: null, href: 'link', level: 'level', anchor: 'link target', src: 'image', alt: 'alt text',
});

/**
 * The undo step of an edit, naming the block by the words the edit leaves it: 'Edited Heading “Harbour notes”'. An
 * edit that only changes fields like these says which, so two link changes read apart from a change to its words:
 * 'Changed the link of Action “Return to the top”'.
 * @param {Block} block @param {Record<string, unknown>} [set] the patch-block set
 */
export function blockEditLabel(block, set = {}) {
  const edits = entries(set);
  const name = stepName(record(entries(block), edits));
  let what = '';
  for (let at = 0; at < edits.length; at++) {
    const field = own(CHANGED, edits[at][0]);
    if (typeof field !== 'string') return `Edited ${name}`;
    what = at === 0 ? field : at === edits.length - 1 ? `${what} and ${field}` : `${what}, ${field}`;
  }
  return what ? `Changed the ${what} of ${name}` : `Edited ${name}`;
}

// A callout's body (`body`), a metric's label under its figure (`metricLabel`) and a quote's text (`quote`): the one
// part block-words.js reads from text, content or slots.body.
export const BODY = new Set(['body', 'metricLabel', 'quote']);

/**
 * The block key a field writes. A link keeps its text under whichever key it already stores, the one the canvas
 * shows; a body under the key block-words.js reads it from ('slots.body' names the callout's body slot).
 * @param {Block} block @param {string} key
 */
export function blockKey(block, key) {
  if (key === 'label') return actionTextKey(block);
  if (key === 'metricFigure') return 'title';
  return apply(has, BODY, [key]) ? bodyKey(block) : key;
}

/**
 * The slot `boundSlots` asks about for a field: a bound body shows the binding's words as its `text`, wherever its
 * own words are stored, so the body locks whichever key holds them.
 * @param {Block} block @param {string} key
 */
export const slotKey = (block, key) => apply(has, BODY, [key]) ? 'text' : blockKey(block, key);

/** The words a field shows for a block. @param {Block} block @param {string} key */
export function fieldSource(block, key) {
  const parts = blockWords(block);
  if (parts) {
    if (key === 'title' || key === 'metricFigure') return parts.title;
    return key === 'attribution' ? parts.attribution : parts.text;
  }
  if (key === 'text') return paragraphWords(block) ?? '';
  if (key === 'anchor') return anchorOf(block);
  const value = key === 'heading' ? headingWords(block) : own(block, blockKey(block, key));
  if (key === 'level') {
    if (value == null) return '2';
    return typeof value === 'string' || typeof value === 'number' ? apply(toText, undefined, [value]) : '';
  }
  if (typeof value === 'string') return value;
  return '';
}

/** What is wrong with a field's words, or ''. @param {string} key @param {string} value */
export function fieldIssue(key, value) {
  text(value);
  if (key === 'level') {
    const level = apply(toNumber, undefined, [value]);
    return apply(isInteger, undefined, [level]) && level >= 1 && level <= 6 ? '' : LEVEL_ERROR;
  }
  if (key === 'src') return isImageSrc(value) ? '' : IMAGE_URL_ERROR;
  if (key === 'anchor') return anchorShapeIssue(value);
  const trimmed = apply(trim, value, []);
  if (key !== 'href') return trimmed ? '' : own(REQUIRED, key) ?? '';
  if (!value) return REQUIRED_HREF;
  if (!matches(/[\s\p{Cc}\p{Cf}\p{Cs}]/u, value) && matches(/^(?:#|\/(?!\/)|https?:\/\/)/i, value)) {
    try {
      coerceFieldValue('url', value);
      return '';
    } catch {
      // The shared URL rules also check the destination after the prefix.
    }
  }
  if (isContactUrl(value)) return safeContactUrl(value) ? '' : CONTACT_ERROR;
  // The rules above decide; these say what to do about the most likely slip.
  if (matches(/^www\./i, trimmed)) return LINK_WWW_ERROR;
  return matches(/^(?:#|\/|https?:)/i, trimmed) ? LINK_TYPO_ERROR : LINK_START_ERROR;
}

/** A field's words as the block stores them; an empty link target removes it.
 * @param {string} key @param {string} value */
export function patchValue(key, value) {
  if (key === 'anchor') return value || undefined;
  return key === 'level' ? apply(toNumber, undefined, [text(value)]) : value;
}

/**
 * The patch-block set that writes a field's words. An edit can fill supplied text or content even if it was blank.
 * A body stored in slots.body rewrites that slot while keeping its other parts.
 * @param {Block} block @param {string} key @param {string} value @returns {Record<string, unknown>}
 */
export function patchSet(block, key, value) {
  if (apply(has, BODY, [key])) {
    if (hasWordSource(own(block, 'text'))) return { text: value };
    if (typeof own(block, 'content') === 'string') return { content: value };
  }
  const at = blockKey(block, key);
  if (at !== 'slots.body') return record([[at, patchValue(key, value)]]);
  return { slots: record(entries(own(block, 'slots')), [['body', value]]) };
}

/** @param {Block} block */
export function blockDeleteLock(block, options = {}) {
  if (own(options, 'readOnly')) return 'The editor is read-only.';
  if (own(options, 'onlyBlock')) return ONLY_BLOCK;
  return own(block, 'binding') != null ? BOUND_BLOCK : '';
}
