// What mail-plain-text.js reads from a document, its fields and field titles, as own data with every built-in taken
// at module load. `snapshot()` gives a reader for one call that describes each object once, however often it is met:
// one key list, one descriptor per string key. No getter, setter or prototype member runs or supplies a value, and a
// revoked or throwing proxy is no data. A record comes back with no prototype; a list is an array whose own index
// keys are exactly 0 to length - 1 (an accessor keeps its place, holding nothing), so a hole or a length that
// disagrees with its keys is no list. A cycle is cut where it closes. Every visit and own key is charged to the
// call's one budget, a shared value its whole first read again at each meeting, and its depth is capped, so a huge,
// deep or repeating input stops with a RangeError of the call's own. The text helpers use saved String and RegExp
// members only, never a live replace, trim, join, repeat or test.

import { isBreak } from './mail-text.js';

export const apply = Reflect.apply, construct = Reflect.construct;
const ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor, define = Reflect.defineProperty;
const create = Object.create, hasOwn = Object.hasOwn, keysOf = Object.keys, isArray = Array.isArray;
const isSafeInteger = Number.isSafeInteger, SavedArray = Array, SavedMap = Map, SavedSet = Set;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const setHas = Set.prototype.has, setAdd = Set.prototype.add, setDelete = Set.prototype.delete;
const exec = RegExp.prototype.exec, slice = String.prototype.slice, trim = String.prototype.trim;
const trimEnd = String.prototype.trimEnd, charCodeAt = String.prototype.charCodeAt, SavedRangeError = RangeError;
const weakGet = WeakMap.prototype.get, weakSet = WeakMap.prototype.set, weights = construct(WeakMap, []);

/** How many values, own keys and renders one call may take. */
export const MAX_STEPS = 250000;
/** How deep a value may sit below what the caller gave, and how deep the text may nest. */
export const MAX_DEPTH = 64;

/** A call's budget: its steps and its own refusal, so no trap's catch and no other call's error passes for it.
 * @typedef {{ used: number, over: RangeError | null }} Budget */
/** @returns {Budget} */
export const steps = () => /** @type {Budget} */ (/** @type {unknown} */ ({ __proto__: null, used: 0, over: null }));
/** Charges `count` steps at `depth`; past MAX_STEPS or MAX_DEPTH the call's own RangeError.
 * @param {Budget} budget @param {number} count @param {number} depth */
export function charge(budget, count, depth) {
  budget.used += count;
  if (budget.used <= MAX_STEPS && depth <= MAX_DEPTH) return;
  budget.over ??= construct(SavedRangeError, ['The plain-text part is too large or too deep to read.']);
  throw budget.over;
}

/** Defines `value` at `key` as plain data, so no prototype setter runs. @param {object} target
 * @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** Appends `value` to a list this module or its caller made. @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);
/** A fresh record with no prototype. @returns {Record<string, unknown>} */
export const blank = () => apply(create, undefined, [null]);
/** Whether `value` is an array, by the saved isArray; a revoked proxy is none. @param {unknown} value
 * @returns {value is unknown[]} */
export function isList(value) {
  try { return apply(isArray, undefined, [value]); } catch { return false; }
}
/** A record's own keys, by the saved Object.keys. @param {object} value @returns {string[]} */
export const keys = (value) => apply(keysOf, undefined, [value]);
/** Whether `pattern` matches `text`, by the saved exec. @param {RegExp} pattern @param {string} text */
export const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;
/** @param {string} text @param {number} start @param {number} [end] */
export const cut = (text, start, end = text.length) => apply(slice, text, [start, end]);
/** @param {string} text */
export const trimmed = (text) => apply(trim, text, []);
/** @param {string} text */
export const trimmedEnd = (text) => apply(trimEnd, text, []);
/** Whether `text` starts with `head`. @param {string} text @param {string} head */
export const startsWith = (text, head) => cut(text, 0, head.length) === head;
/** `count` copies of `text`. @param {string} text @param {number} count */
export function repeat(text, count) {
  let out = '';
  for (let i = 0; i < count; i++) out += text;
  return out;
}
/** The text with each CR LF or lone CR as LF, then each LF followed by `indent`. @param {string} text
 * @param {string} [indent] */
export function lines(text, indent = '') {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = apply(charCodeAt, text, [i]);
    if (code === 13 && i + 1 < text.length && apply(charCodeAt, text, [i + 1]) === 10) continue;
    out += code === 13 || code === 10 ? `\n${indent}` : cut(text, i, i + 1);
  }
  return out;
}
/** Whether a set holds `value`, by the saved has. @param {Set<unknown>} set @param {unknown} value */
export const holds = (set, value) => apply(setHas, set, [value]);
/** @param {Set<unknown>} set @param {unknown} value */
export const enter = (set, value) => apply(setAdd, set, [value]);
/** @param {Set<unknown>} set @param {unknown} value */
export const leave = (set, value) => apply(setDelete, set, [value]);
/** A set of `values`, filled by the saved add. @param {unknown[]} values @returns {Set<unknown>} */
export function setOf(values) {
  const set = construct(SavedSet, []);
  for (let i = 0; i < values.length; i++) enter(set, values[i]);
  return set;
}

/** `resolve` kept per field and fallback for one call: its fields are the call's own copy, so a bound field gives
 * the same value at every meeting and is resolved once, not again at each render. A field path holds no NUL.
 * @param {(field: string, fallback?: string) => unknown} resolve
 * @returns {(field: string, fallback?: string) => unknown} */
export function once(resolve) {
  const made = construct(SavedMap, []);
  return (field, fallback) => {
    const key = fallback === undefined ? field : `${field}\0${fallback}`;
    if (!apply(mapHas, made, [key])) apply(mapSet, made, [key, resolve(field, fallback)]);
    return apply(mapGet, made, [key]);
  };
}

/** An array index, written the one way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return apply(isSafeInteger, undefined, [index]) && index >= 0 && '' + index === key ? index : -1;
}

/** A reader for one call: each object is described and copied once, however often it is met; what a trap throws,
 * a function or a symbol is undefined. @param {Budget} budget @returns {(value: unknown) => unknown} */
export function snapshot(budget) {
  const done = construct(SavedMap, []), open = construct(SavedSet, []);
  let deepest = 0;
  /** @param {unknown} value @param {number} [depth] @returns {unknown} */
  function own(value, depth = 0) {
    charge(budget, 1, depth);
    if (deepest < depth) deepest = depth;
    if (typeof value === 'function' || typeof value === 'symbol') return undefined;
    if (value === null || typeof value !== 'object') return value;
    if (apply(mapHas, done, [value])) {
      const seen = apply(mapGet, done, [value]), below = depth + seen.height;
      charge(budget, seen.weight, below);
      if (deepest < below) deepest = below;
      return seen.copy;
    }
    if (holds(open, value)) return undefined;
    enter(open, value);
    const start = budget.used, outer = deepest;
    deepest = depth;
    try {
      const copy = read(value, depth), weight = budget.used - start;
      apply(mapSet, done, [value, { __proto__: null, copy, weight, height: deepest - depth }]);
      if (copy !== undefined) apply(weakSet, weights, [copy, weight]);
      return copy;
    } finally {
      leave(open, value);
      if (deepest < outer) deepest = outer;
    }
  }
  /** One pass over the value's own string keys, charged before any is described. @param {object} value
   * @param {number} depth */
  function read(value, depth) {
    const data = blank();
    let list = false, length = -1, count = 0, names;
    try {
      list = apply(isArray, undefined, [value]);
      names = apply(ownKeys, undefined, [value]);
    } catch {
      return undefined;
    }
    charge(budget, names.length, depth);
    try {
      for (let i = 0; i < names.length; i++) {
        const key = names[i];
        if (typeof key !== 'string') continue;
        const field = apply(describe, undefined, [value, key]);
        if (field === undefined) continue;
        const plain = apply(hasOwn, undefined, [field, 'value']);
        if (list && key === 'length') length = plain ? field.value : -1;
        else if (list && indexOf(key) < 0) continue;
        else {
          if (list) count += 1;
          if (plain && field.enumerable === true) put(data, key, field.value);
          else if (list) put(data, key, undefined);
        }
      }
    } catch {
      return undefined;
    }
    if (!list) {
      const names = keys(data);
      for (let i = 0; i < names.length; i++) put(data, names[i], own(data[names[i]], depth + 1));
      return data;
    }
    if (!apply(isSafeInteger, undefined, [length]) || length < 0 || count !== length) return undefined;
    /** @type {unknown[]} */ const items = construct(SavedArray, [length]);
    for (let i = 0; i < length; i++) {
      if (!apply(hasOwn, undefined, [data, '' + i])) return undefined;
      put(items, i, own(data['' + i], depth + 1));
    }
    return items;
  }
  return own;
}

/** What reading a copy cost the call when it was first read, else 0, so a render that walks a copy past the
 * renderer's own charges (a list's lines, a form's options) can charge that walk again at each meeting.
 * @param {unknown} copy @returns {number} */
export const weightOf = (copy) => apply(weakGet, weights, [copy]) ?? 0;

/** The records in a copied title list, in order; anything else, and a value that is no list, is left out.
 * @param {unknown} list @returns {{ name: string, title?: string }[]} */
export function titlesOf(list) {
  /** @type {unknown[]} */ const out = construct(SavedArray, []);
  for (let i = 0; isList(list) && i < list.length; i++) {
    const item = list[i];
    if (item !== null && typeof item === 'object' && !isList(item)) append(out, item);
  }
  return /** @type {{ name: string, title?: string }[]} */ (/** @type {unknown} */ (out));
}

/** Blocks that are a paragraph, and those one may stand in, when it is stored as runs (mail-runs.js). */
export const PARAGRAPH = setOf(['paragraph', 'body', 'text', 'rich-text']);
export const PROSE = setOf(['paragraph', 'body', 'text', 'rich-text', 'quote', 'cards', 'hero']);
const WORDED = setOf(['text', 'code', 'link', 'action', 'button']);
/** What to read of a paragraph's part with no words of its own, as the HTML reads it: a line break or its children,
 * never its name or a setting. Undefined for any other part. @param {any} node */
export const runPart = (node) => typeof node.type !== 'string' || holds(WORDED, node.type) || node.text !== undefined
  || node.content !== undefined || isList(node.blocks) ? undefined
  : isBreak(node.type) ? '\n' : node.children ?? '';
