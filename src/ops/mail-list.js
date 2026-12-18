// How Email draws a list block: a real list a screen reader announces, `<ol start>` for a numbered one and `<ul>`
// for the rest, each nested list inside its item (mail-list-style.js). A task item keeps its box in its words ("☐"),
// as no mail app draws a checkbox. Numbering, markers and nesting come from the same reader as Web and Terminal
// (list-items.js), and the plain-text part writes the same markers as words ("•", "3."). A bound list is not drawn
// here: it shows its field's words as a paragraph.
// The content is read as own enumerable data, each (object, key) described once per call however often the object
// is met, with every built-in taken at module load: no getter, setter or prototype member runs or supplies a value,
// and a hostile or revoked proxy is no data. The list reader gets a copy built from those reads. A list whose own
// length is past 65,535 has no items, content nested past 64 levels is left out, and content past 1,000,000 values
// and characters, or markup past 1,000,000 characters, draws as an empty list, so shared content cannot exhaust
// memory.
import { listOf } from '../model/list-items.js';
import { LIST_ITEM, listBox } from './mail-list-style.js';

/** @typedef {import('../model/list-items.js').List} List */
/** @typedef {{ list: boolean, length: number, data: Record<string, unknown>, items: [number, unknown][] }} Own */
/** @typedef {(value: unknown) => Own} Reader */

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Object.getOwnPropertyDescriptor;
const define = Object.defineProperty, hasOwn = Object.hasOwn, isArray = Array.isArray, freeze = Object.freeze;
const isSafeInteger = Number.isSafeInteger, SavedMap = Map;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapDelete = Map.prototype.delete;
const toWellFormed = String.prototype.toWellFormed;
// A list with a longer own length has no items, so its length cannot make a loop run for ever.
const MAX_LENGTH = 65535;
// Content nested deeper is left out, so content inside itself cannot exhaust the stack.
const MAX_DEPTH = 64;
// Content past this many values and characters, or markup past this many characters, draws as an empty list.
const MAX_SIZE = 1_000_000;
// The one empty paragraph an unbound list with no items draws, so its row keeps its place.
const EMPTY = '<p></p>';
// Thrown inside a call when content or markup passes MAX_SIZE; never leaves the module.
const TOO_BIG = freeze({ __proto__: null });
// The same references as mail-markup.js `escape`, looked up in a record with no prototype.
const ENTITY = freeze({ __proto__: null, '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;',
  '\r': '&#13;' });
/** @type {Own} */
const NO_DATA = freeze({ __proto__: null, list: false, length: 0, data: freeze({ __proto__: null }),
  items: /** @type {[number, unknown][]} */ (/** @type {unknown} */ (freeze([]))) });

/** Defines `value` at `key` as plain data, so no prototype setter runs. @param {object} target
 * @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  define(target, key, /** @type {PropertyDescriptor} */
    ({ __proto__: null, value, writable: true, enumerable: true, configurable: true }));
}

/** An array index, written the one way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return isSafeInteger(index) && index >= 0 && index < 0xffffffff && '' + index === key ? index : -1;
}

/** One pass over the value's own string keys, each described once (a list's `length` first); accessors and hidden
 * keys supply nothing. A list keeps its own indexes below its own length, in order; a list whose own length is not
 * 0 to 65,535 is no data, and so is a value whose trap throws. @param {object} value @returns {Own} */
function describeAll(value) {
  /** @type {Record<string, unknown>} */ const data = { __proto__: null };
  /** @type {[number, unknown][]} */ const found = [];
  let list = false, length = 0;
  try {
    list = isArray(value);
    if (list) {
      const field = describe(value, 'length');
      length = field !== undefined && hasOwn(field, 'value') ? field.value : -1;
      if (!isSafeInteger(length) || length < 0 || length > MAX_LENGTH) return NO_DATA;
    }
    const keys = ownKeys(value);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i], index = list && typeof key === 'string' ? indexOf(key) : -1;
      if (typeof key !== 'string' || (list && (index < 0 || index >= length))) continue;
      const field = describe(value, key);
      if (field === undefined || field.enumerable !== true || !hasOwn(field, 'value')) continue;
      if (!list) put(data, key, field.value);
      else {
        let at = found.length;
        for (; at > 0 && found[at - 1][0] > index; at -= 1) put(found, at, found[at - 1]);
        put(found, at, [index, field.value]);
      }
    }
  } catch {
    return NO_DATA;
  }
  return list ? { list, length, data: NO_DATA.data, items: found } : { list, length: 0, data, items: found };
}

/** A reader for one call: each object is described once, however often it is met. @returns {Reader} */
function reader() {
  const seen = new SavedMap();
  return (value) => {
    if (value === null || typeof value !== 'object') return NO_DATA;
    let found = apply(mapGet, seen, [value]);
    if (found === undefined) apply(mapSet, seen, [value, found = describeAll(value)]);
    return found;
  };
}

/** A copy of the list content for the list reader, from the reader's one description of each object: records have
 * no prototype, lists keep their holes and length, and a function is left out. An object met again inside itself is
 * its copy again, as the reader meets it; one met again beside itself is copied again, as the reader reads it again,
 * and every copy counts toward MAX_SIZE with each value and character. @param {Reader} read @param {unknown} content */
function copyOf(read, content) {
  const path = new SavedMap();
  let size = 0;
  /** @param {unknown} from @param {number} depth @returns {unknown} */
  const take = (from, depth) => {
    size += typeof from === 'string' ? from.length + 1 : 1;
    if (size > MAX_SIZE) throw TOO_BIG;
    if (typeof from === 'function') return undefined;
    if (from === null || typeof from !== 'object') return from;
    const open = apply(mapGet, path, [from]);
    if (open !== undefined) return open;
    if (depth >= MAX_DEPTH) return undefined;
    const found = read(from), to = found.list ? [] : { __proto__: null };
    apply(mapSet, path, [from, to]);
    fill(found, to, depth);
    apply(mapDelete, path, [from]);
    return to;
  };
  /** @param {Own} found @param {object} to @param {number} depth */
  const fill = (found, to, depth) => {
    for (let i = 0; i < found.items.length; i += 1) put(to, found.items[i][0], take(found.items[i][1], depth + 1));
    if (found.list) define(to, 'length', /** @type {PropertyDescriptor} */ ({ __proto__: null, value: found.length }));
    const keys = found.list ? [] : ownKeys(found.data);
    for (let i = 0; i < keys.length; i += 1) {
      const key = /** @type {string} */ (keys[i]), kept = take(found.data[key], depth + 1);
      if (kept !== undefined) put(to, key, kept);
    }
  };
  /** @type {Record<string, unknown>} */ const root = { __proto__: null };
  const found = read(content);
  // The content's own keys, as a record; a list has none the list reader reads.
  if (found !== NO_DATA && !found.list) fill(found, root, 0);
  put(root, 'type', 'list');
  return root;
}

/** The places of a list the list reader made, refused past MAX_LENGTH. @param {unknown} value @returns {any[]} */
function places(value) {
  if (!isArray(value) || value.length > MAX_LENGTH) throw TOO_BIG;
  return value;
}

/** `text` with markup characters written as references, one character at a time. @param {string} text */
function escapeText(text) {
  const whole = apply(toWellFormed, text, []);
  let out = '';
  for (let i = 0; i < whole.length; i += 1) {
    out += ENTITY[whole[i]] ?? whole[i];
    if (out.length > MAX_SIZE) throw TOO_BIG;
  }
  return out;
}

/** Appends `piece` to the markup so far, refused past MAX_SIZE. @param {string} out @param {string} piece */
function grow(out, piece) {
  if (out.length + piece.length > MAX_SIZE) throw TOO_BIG;
  return out + piece;
}

/** @param {List} list @param {number} level @returns {string} */
function draw(list, level) {
  const numbered = list.ordered && !list.task;
  const tag = numbered ? 'ol' : 'ul';
  const start = numbered && list.start !== 1 ? ` start="${list.start}"` : '';
  const kind = numbered ? 'decimal' : list.task ? 'none' : undefined;
  const items = places(list.items);
  let out = `<${tag}${start}${listBox(level, kind)}>`;
  for (let i = 0; i < items.length; i += 1) {
    const { text, checked, lists } = items[i];
    // The box listMarker gives a task item: list-items.js reads `checked` as true or not.
    const words = list.task ? `${checked === true ? '☑' : '☐'}${text && ` ${text}`}` : text;
    out = grow(out, `<li${LIST_ITEM}><div dir="auto">`);
    out = grow(out, escapeText(words));
    out = grow(out, '</div>');
    const nested = places(lists);
    for (let j = 0; j < nested.length; j += 1) out = grow(out, draw(nested[j], level + 1));
    out = grow(out, '</li>');
  }
  return grow(out, `</${tag}>`);
}

/**
 * The list, or undefined when the content is a bound list (the caller draws its words instead). An unbound list
 * with no items draws one empty paragraph so its row keeps its place, and so does content refused as too big.
 * @param {Record<string, unknown>} content the mail node's content, the block without its id and type
 * @returns {string | undefined}
 */
export function mailList(content) {
  try {
    const list = listOf(copyOf(reader(), content));
    if (!list) return;
    return list.items.length ? draw(list, 0) : EMPTY;
  } catch (error) {
    if (error === TOO_BIG) return EMPTY;
    throw error;
  }
}
