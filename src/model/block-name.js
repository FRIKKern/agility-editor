// A block's names for the editor panel and the canvas. Every built-in is taken at module load, so page code that later
// replaces a String, Array, Object or Reflect member, or TypeError itself, names no block differently. A block is
// read once, through its own enumerable data properties, into a record with no prototype: no getter runs, nothing
// planted on Object.prototype or Array.prototype is read, and a proxy whose trap throws is refused with a fresh error.
import { blockWords, hasText, isMetric, paragraphWords } from './block-words.js';
import { typeName } from './block-type-name.js';
import { displayBlock } from './bound-display.js';
import { formName } from './form-words.js';
import { imageName, isImageBlock } from './image-name.js';
import { listName, listOf } from './list-items.js';
import { olderName } from './older-names.js';
import { plainName } from './plain-block.js';
import { labelWords, richText } from './rich-text.js';
import { shortLabel } from './short-label.js';

export { shortLabel };

const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys;
const describe = Reflect.getOwnPropertyDescriptor, define = Reflect.defineProperty, freeze = Object.freeze;
const hasOwn = Object.hasOwn, isArray = Array.isArray, isSafe = Number.isSafeInteger;
const trim = String.prototype.trim, Refusal = TypeError;

const NAME_KEYS = /** @type {readonly string[]} */ (
  apply(freeze, undefined, [['label', 'title', 'name', 'heading', 'text']]));

/** A fresh TypeError from the constructor taken at load; never what a trap threw. @param {string} message */
const refuse = (message) => apply(construct, undefined, [Refusal, [message]]);

/** Whether `count` is a list length: a safe integer from 0 to 2^32 - 1. @param {unknown} count */
const isLength = (count) => apply(isSafe, undefined, [count]) && /** @type {number} */ (count) >= 0
  && /** @type {number} */ (count) <= 2 ** 32 - 1;

/** Defines `value` at `key` as plain data; no setter on a prototype runs. @param {object} target
 * @param {PropertyKey} key @param {unknown} value */
function put(target, key, value) {
  const own = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  apply(define, undefined, [target, key, own]);
}

/** `text` without its outer white space, by the String member taken at load. @param {string} text */
const trimmed = (text) => apply(trim, text, []);

/** The own data value at `key` of a descriptor-readable object, else undefined; no getter runs.
 * @param {object} value @param {PropertyKey} key @param {boolean} [hidden] */
function ownAt(value, key, hidden = false) {
  const entry = apply(describe, undefined, [value, key]);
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
    if (apply(isArray, undefined, [block])) return data;
    const keys = apply(ownKeys, undefined, [block]);
    const count = ownAt(keys, 'length', true);
    if (!isLength(count)) throw refuse('A block lists no usable keys');
    for (let i = 0; i < count; i += 1) {
      const key = ownAt(keys, i);
      if (typeof key !== 'string') continue;
      const entry = apply(describe, undefined, [block, key]);
      if (entry === undefined || entry.enumerable !== true || !apply(hasOwn, undefined, [entry, 'value'])) continue;
      put(data, key, entry.value);
    }
  } catch {
    throw refuse('A block is read as plain data, and this one cannot be read');
  }
  return data;
}

/** A dense copy of a list's own items below its own length; a value that is no list has none. A hole, an
 * accessor, a length that is no list length, a revoked proxy or a trap that throws refuses the list with a fresh
 * TypeError, so Array.prototype never supplies an item. @param {unknown} list @returns {unknown[]} */
function ownList(list) {
  /** @type {unknown[]} */ const items = [];
  try {
    if (list === null || typeof list !== 'object' || !apply(isArray, undefined, [list])) return items;
    const length = ownAt(list, 'length', true);
    if (!isLength(length)) throw refuse('A list has no usable length');
    for (let i = 0; i < /** @type {number} */ (length); i += 1) {
      const entry = apply(describe, undefined, [list, i]);
      if (entry === undefined || !apply(hasOwn, undefined, [entry, 'value'])) throw refuse('A list has a hole');
      put(items, i, entry.value);
    }
  } catch {
    throw refuse('A card list is read as plain data, and this one cannot be read');
  }
  return items;
}

/** A card's first words: its title, else its body, from the card or its slots; '' when it has none.
 * @param {Record<string, unknown>} card own data, as `ownBlock` reads it */
function cardWords(card) {
  const slots = ownBlock(card.slots);
  const body = card.text ?? card.body ?? card.content ?? slots.body;
  return firstWords([trimmed(richText(card.title ?? slots.title)), trimmed(richText(body))]);
}

/** The first words of a card collection, the block's own slots first, then its items in order; '' for none.
 * @param {Record<string, unknown>} data the block's own data */
function firstCard(data) {
  const lead = cardWords({ __proto__: null, slots: data.slots });
  if (lead) return lead;
  const items = ownList(data.items);
  for (let i = 0; i < items.length; i += 1) {
    const words = cardWords(ownBlock(items[i]));
    if (words) return words;
  }
  return '';
}

/** The first of `values` with visible words, trimmed, else ''. @param {unknown[]} values */
function firstWords(values) {
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    if (hasText(value)) return trimmed(value);
  }
  return '';
}

/** A legacy text slot suppresses rich action copy. Plain labels keep their original naming priority.
 * @param {Record<string, unknown>} data */
const nameLabel = data => typeof data.text === 'string' ? data.label : labelWords(data.type, data.label);

/** The editor panel label, falling back to the block ID for other block types, '' when the ID is no string.
 * @param {import('./types.js').Block} block @returns {string} */
export function blockLabel(block) {
  const data = ownBlock(block);
  if (isImageBlock(data)) return blockName(data);
  if (data.type === 'form') return formName(data);
  for (let i = 0; i < NAME_KEYS.length; i += 1) {
    const key = NAME_KEYS[i];
    const val = key === 'label' ? nameLabel(data) : data[key];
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
  const data = ownBlock(block), plain = plainName(data);
  return plain === undefined ? labelOf(data, fallback) : plain || (fallback ?? olderName(data.type));
}

/** The name the block's own fields give it, for a block Web draws itself and for every message about a block.
 * @param {Record<string, unknown>} data @param {string} [fallback] */
function labelOf(data, fallback) {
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
  const label = nameLabel(data);
  const name = firstWords([label, data.title, data.name, data.heading, data.text, paragraph])
    || firstWords([blockWords(data)?.text]);
  if (name) return name;
  if (data.type === 'cards') return firstCard(data) || named;
  const list = listOf(data);
  if (list) return listName(list, named);
  return named;
}

/** @typedef {import('./binding.js').DocValues} DocValues */
/** @typedef {import('./bound-display.js').FieldTitles} FieldTitles */

/** A short name for controls and findings, Email's among them.
 * @param {unknown} block @param {DocValues} [doc] @param {FieldTitles} [fields] */
export function blockName(block, doc, fields) {
  let type;
  try {
    const data = ownBlock(block);
    type = data.type;
    const shown = displayBlock(/** @type {import('./types.js').Block} */ (data), doc, fields);
    return shortLabel(labelOf(ownBlock(shown)));
  } catch {
    return typeName(type);
  }
}
