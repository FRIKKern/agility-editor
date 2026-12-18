// A block's names for the editor panel and the canvas. Every built-in is taken at module load, so page code that later
// replaces a String, Array, Object or Reflect member, or TypeError itself, names no block differently. A block is
// read once, through its own enumerable data properties, into a record with no prototype: no getter runs, nothing
// planted on Object.prototype or Array.prototype is read, and a proxy whose trap throws is refused with a fresh error.
import { blockWords, cardWords, hasText, isMetric, paragraphWords } from './block-words.js';
import { typeName } from './block-type-name.js';
import { displayBlock } from './bound-display.js';
import { formName } from './form-words.js';
import { imageName, isImageBlock } from './image-name.js';
import { listName, listOf } from './list-items.js';
import { shortLabel } from './short-label.js';

export { shortLabel };

const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys;
const describe = Reflect.getOwnPropertyDescriptor, define = Reflect.defineProperty, freeze = Object.freeze;
const hasOwn = Object.hasOwn, isArray = Array.isArray, isSafe = Number.isSafeInteger;
const trim = String.prototype.trim, Refusal = TypeError;

const NAME_KEYS = freeze(['label', 'title', 'name', 'heading', 'text']);

/** A fresh TypeError from the constructor taken at load; never what a trap threw. @param {string} message */
const refuse = (message) => construct(Refusal, [message]);

/** `text` without its outer white space, by the String member taken at load. @param {string} text */
const trimmed = (text) => apply(trim, text, []);

/** The own data value at `key` of a descriptor-readable object, else undefined; no getter runs.
 * @param {object} value @param {PropertyKey} key @param {boolean} [hidden] */
function ownAt(value, key, hidden = false) {
  const entry = describe(value, key);
  return entry !== undefined && (hidden || entry.enumerable === true) && apply(hasOwn, undefined, [entry, 'value'])
    ? entry.value : undefined;
}

/** The block's own enumerable string-keyed data, in a record with no prototype. A value that is not an object, or
 * is a list, has none. A revoked proxy, or one whose trap throws, is refused with a fresh TypeError.
 * @param {unknown} block @returns {Record<string, unknown>} */
function ownBlock(block) {
  /** @type {Record<string, unknown>} */ const data = { __proto__: null };
  if (block === null || typeof block !== 'object') return data;
  try {
    if (isArray(block)) return data;
    const keys = ownKeys(block);
    const count = ownAt(keys, 'length', true);
    if (!isSafe(count) || count < 0 || count > 2 ** 32 - 1) throw refuse('A block lists no usable keys');
    for (let i = 0; i < count; i += 1) {
      const key = ownAt(keys, i);
      if (typeof key !== 'string') continue;
      const entry = describe(/** @type {object} */ (block), key);
      if (entry === undefined || entry.enumerable !== true || !apply(hasOwn, undefined, [entry, 'value'])) continue;
      const own = { __proto__: null, value: entry.value, writable: true, enumerable: true, configurable: true };
      define(data, key, /** @type {PropertyDescriptor} */ (own));
    }
  } catch {
    throw refuse('A block is read as plain data, and this one cannot be read');
  }
  return data;
}

/** The first own item of a list, or undefined when it has none: an empty list never reaches Array.prototype[0].
 * @param {unknown} list */
function firstItem(list) {
  try {
    if (!isArray(list)) return undefined;
    const length = ownAt(/** @type {object} */ (list), 'length', true);
    if (!isSafe(length) || length <= 0 || length > 2 ** 32 - 1) return undefined;
    return ownAt(/** @type {object} */ (list), '0');
  } catch {
    return undefined;
  }
}

/** The first of `values` with visible words, trimmed, else ''. @param {unknown[]} values */
function firstWords(values) {
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    if (hasText(value)) return trimmed(value);
  }
  return '';
}

/** The editor panel label, falling back to the block ID for other block types, '' when the ID is no string.
 * @param {import('./types.js').Block} block @returns {string} */
export function blockLabel(block) {
  const data = ownBlock(block);
  if (isImageBlock(data)) return blockName(data);
  if (data.type === 'form') return formName(data);
  for (let i = 0; i < NAME_KEYS.length; i += 1) {
    const val = data[NAME_KEYS[i]];
    if (typeof val === 'string' && trimmed(val)) return trimmed(val);
  }
  const paragraph = paragraphWords(/** @type {import('./types.js').Block} */ (data));
  return (typeof paragraph === 'string' && trimmed(paragraph)) || (typeof data.id === 'string' ? data.id : '');
}

/**
 * The canvas block group's accessible name, using its type when there are no words.
 * Pass an empty fallback to use only authored words on the published page.
 * @param {import('./types.js').Block} block @param {string} [fallback]
 */
export function canvasLabel(block, fallback) {
  const data = ownBlock(block);
  const named = fallback === undefined ? typeName(data.type) : fallback;
  if (isImageBlock(data)) return imageName(data, named);
  if (data.type === 'form') return formName(data, named);
  if (isMetric(data)) {
    // A metric is named by its figure and its label together, in plain words: "48%, Readers who finish the page".
    const { title, text } = /** @type {import('./block-words.js').BlockWords} */ (blockWords(data));
    const figure = trimmed(title), label = trimmed(text);
    const name = figure && label ? `${figure}, ${label}` : figure || label;
    if (name) return name;
  }
  const paragraph = paragraphWords(/** @type {import('./types.js').Block} */ (data));
  if (paragraph !== undefined && !hasText(paragraph)) return firstWords([data.label, data.name]) || named;
  const name = firstWords([data.label, data.title, data.name, data.heading, data.text, paragraph])
    || firstWords([blockWords(data)?.text]);
  if (name) return name;
  if (data.type === 'cards') return firstItem(cardWords(data)) ?? named;
  const list = listOf(data);
  if (list) return listName(list, named);
  return named;
}

/** @typedef {import('./binding.js').DocValues} DocValues */
/** @typedef {import('./bound-display.js').FieldTitles} FieldTitles */

/** A short canvas name for controls and findings.
 * @param {unknown} block @param {DocValues} [doc] @param {FieldTitles} [fields] */
export function blockName(block, doc, fields) {
  let type;
  try {
    const data = ownBlock(block);
    type = data.type;
    return shortLabel(canvasLabel(displayBlock(/** @type {import('./types.js').Block} */ (data), doc, fields)));
  } catch {
    return typeName(type);
  }
}
