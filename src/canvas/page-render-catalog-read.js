// What page-render-catalog.js reads from a catalog block, its parts and its markup options, as own data with every
// built-in taken at module load. A reader describes each object once per call, however often it is met: one key
// list, one descriptor per string key (a list's length among them). No getter, setter or prototype member runs or
// supplies a value, and a revoked or throwing proxy is no data. A list is an array whose own index keys are exactly 0
// to length - 1, so a hole or a length that disagrees with its keys is no list. The words helpers write with saved
// RegExp exec and String members, never a live replace, trim, join or encode.
import { hasText } from '../model/block-words.js';
import { richText } from '../model/rich-text.js';

/** @typedef {{ kind: 0 | 1 | 2, data: Record<string, unknown>, items: readonly unknown[] }} Own */
/** @typedef {(value: unknown) => Own} Reader */

export const apply = Reflect.apply, construct = Reflect.construct;
const ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor, define = Reflect.defineProperty;
const create = Object.create, freeze = Object.freeze, hasOwn = Object.hasOwn, isArray = Array.isArray;
const isSafeInteger = Number.isSafeInteger, isInteger = Number.isInteger, min = Math.min, max = Math.max;
export const SavedArray = Array;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, encode = encodeURIComponent;
const exec = RegExp.prototype.exec, slice = String.prototype.slice, trim = String.prototype.trim;
const codePointAt = String.prototype.codePointAt, hex = Number.prototype.toString;
const MAX_LENGTH = 65535;
const GAP = /^\s$/, NAMED = /^[\\/\p{Cc}\p{Cs}]$/u, LAYOUT = /^[a-z][a-z-]{0,23}$/;

const NONE = /** @type {Own} */ (freeze({ __proto__: null, kind: 0, data: freeze(create(null)),
  items: freeze(construct(SavedArray, [0])) }));

/** Defines `value` at `key` as plain data, so no prototype setter runs. @param {object} target
 * @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** An array index, written the one way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return apply(isSafeInteger, undefined, [index]) && index >= 0 && '' + index === key ? index : -1;
}

/** One pass over the value's own string keys, each described once; a trap's throw is no data. @param {object} value
 * @returns {Own} */
function describeAll(value) {
  /** @type {Record<string, unknown>} */ const data = create(null);
  let list = false, length = -1, count = 0;
  try {
    list = apply(isArray, undefined, [value]);
    const keys = apply(ownKeys, undefined, [value]);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') continue;
      const field = apply(describe, undefined, [value, key]);
      if (field === undefined) continue;
      const plain = apply(hasOwn, undefined, [field, 'value']);
      if (list && key === 'length') length = plain ? field.value : -1;
      else if (list && indexOf(key) < 0) continue;
      else {
        if (list) count += 1;
        // A list keeps an accessor's or hidden index's place, holding nothing.
        if (plain && field.enumerable === true) put(data, key, field.value);
        else if (list) put(data, key, undefined);
      }
    }
  } catch {
    return NONE;
  }
  if (!list) return /** @type {Own} */ ({ __proto__: null, kind: 1, data, items: NONE.items });
  if (!apply(isSafeInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH || count !== length) return NONE;
  /** @type {unknown[]} */ const items = construct(SavedArray, [length]);
  for (let i = 0; i < length; i++) {
    if (!apply(hasOwn, undefined, [data, '' + i])) return NONE;
    put(items, i, data['' + i]);
  }
  return /** @type {Own} */ ({ __proto__: null, kind: 2, data: NONE.data, items });
}

/** A reader for one call: each object is described once, however often it is met. @returns {Reader} */
export function reader() {
  const seen = construct(SavedMap, []);
  return (value) => {
    if (value === null || typeof value !== 'object') return NONE;
    let own = apply(mapGet, seen, [value]);
    if (own === undefined) {
      own = describeAll(value);
      apply(mapSet, seen, [value, own]);
    }
    return own;
  };
}

/** A fresh record with no prototype holding `data`'s own values. @param {Record<string, unknown>} data */
export function copy(data) {
  /** @type {Record<string, unknown>} */ const out = create(null);
  const keys = apply(ownKeys, undefined, [data]);
  for (let i = 0; i < keys.length; i++) {
    const key = /** @type {string} */ (keys[i]);
    put(out, key, data[key]);
  }
  return out;
}

/** @param {RegExp} pattern @param {string} text */
const found = (pattern, text) => apply(exec, pattern, [text]) !== null;

/** @param {string} text */
export const trimmed = (text) => /** @type {string} */ (apply(trim, text, []));

/** Whether a gallery's layout is a plain name. @param {unknown} value @returns {value is string} */
export const isLayout = (value) => typeof value === 'string' && found(LAYOUT, value);

/** Plain words from a string or inline runs on one line: each run of white space one space, none at either end.
 * @param {unknown} value */
export function words(value) {
  const text = typeof value === 'string' ? value : value !== null && typeof value === 'object' ? richText(value) : '';
  if (!hasText(text)) return '';
  let out = '', gap = false;
  for (let i = 0; i < text.length; i++) {
    const unit = /** @type {string} */ (apply(slice, text, [i, i + 1]));
    if (found(GAP, unit)) gap = out !== '';
    else {
      out += gap ? ' ' + unit : unit;
      gap = false;
    }
  }
  return out;
}

/** A heading level, 1 to 6, `fallback` for anything else. @param {unknown} value @param {number} fallback */
export const level = (value, fallback) => apply(isInteger, undefined, [value])
  ? /** @type {number} */ (apply(min, undefined, [6, apply(max, undefined, [1, value])])) : fallback;

/** An anchor as a link to its place on this page; '' when no address can carry it (a lone surrogate).
 * @param {string} anchor */
export function anchorHref(anchor) {
  try {
    return '#' + apply(encode, undefined, [anchor]);
  } catch {
    return '';
  }
}

/**
 * A place as one name: its parts joined by '/'. Inside a part, each backslash, '/', control character and lone
 * surrogate is written as `\u{hex}`. HTML reads a carriage return as a line feed and a NUL or a lone surrogate as
 * U+FFFD, so left as they are, two places could share one name. @param {string[]} at
 */
export function placeName(at) {
  let out = '';
  for (let i = 0; i < at.length; i++) {
    const part = at[i];
    if (i) out += '/';
    for (let j = 0; j < part.length;) {
      const point = /** @type {number} */ (apply(codePointAt, part, [j])), size = point > 0xffff ? 2 : 1;
      const char = /** @type {string} */ (apply(slice, part, [j, j + size]));
      out += found(NAMED, char) ? '\\u{' + apply(hex, point, [16]) + '}' : char;
      j += size;
    }
  }
  return out;
}

/** @param {unknown} value */
const filled = (value) => typeof value === 'string' && trimmed(value) !== '';

/** A gallery item as a figure with no prototype, its `child` and `content` records copied too, null when it has
 * no picture (as figureSource in bound-display.js reads one) and no alt words. @param {unknown} item
 * @param {Reader} read @returns {Record<string, unknown> | null} */
export function figureOf(item, read) {
  /** @type {Record<string, unknown>} */ let figure;
  if (typeof item === 'string') put(figure = create(null), 'src', item);
  else if (read(item).kind === 1) figure = copy(read(item).data);
  else return null;
  put(figure, 'type', 'figure');
  const child = read(figure.child), content = read(figure.content);
  if (child.kind === 1) put(figure, 'child', copy(child.data));
  if (content.kind === 1) put(figure, 'content', copy(content.data));
  const source = filled(figure.src) || filled(child.data.src)
    || (content.kind === 1 ? filled(content.data.src) : filled(figure.content));
  return source || hasText(figure.alt) ? figure : null;
}
