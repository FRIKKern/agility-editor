// What tui-keys.js reads from a section, its options, key inputs and focus state, as own data, with every built-in
// it calls taken at load. Each object is read once per call: its own keys listed once and each key described once,
// into a raw read memoised in a WeakMap that every argument of the call shares. A copy is memoised apart from that
// read, and only when nothing inside it was cut, so a copy cut short by a cycle or by DEPTH is never reused on another
// path: that path copies again from the memoised read, and STEPS bounds the work a shared chain can cause.
// Records copy onto a null prototype, so a planted Object.prototype member never supplies a value. A list copies only
// when its own `length` is a whole number from 0 to 2^32 - 1 and its own keys, symbols included, are exactly that
// many index keys below it plus `length`, each a data property: anything else is no value. A getter never runs, and
// an object a trap makes unreadable (a revoked or throwing proxy) copies as no value.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedString = String, SavedWeakMap = WeakMap, SavedRangeError = RangeError;
export const apply = SavedReflect.apply;
const construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const create = SavedObject.create, hasOwnOf = SavedObject.hasOwn, freezeOf = SavedObject.freeze;
const isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger, isSafeInteger = SavedNumber.isSafeInteger;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const weakHas = SavedWeakMap.prototype.has, weakDelete = SavedWeakMap.prototype.delete;
const trim = SavedString.prototype.trim, lower = SavedString.prototype.toLowerCase;
const charCodeAt = SavedString.prototype.charCodeAt, slice = SavedString.prototype.slice;

/** How deep a copy goes, and how many objects one call copies; past either a value copies as no value. */
const DEPTH = 512, STEPS = 100000;

/** @param {object} value @param {PropertyKey} key */
export const hasOwn = (value, key) => apply(hasOwnOf, undefined, [value, key]);
/** @template T @param {T} value @returns {Readonly<T>} */
export const freeze = (value) => /** @type {Readonly<T>} */ (apply(freezeOf, undefined, [value]));
/** @param {string} message */
export const rangeError = (message) => construct(SavedRangeError, [message]);
/** @template [T=unknown] @returns {Record<string, T>} */
export const newRecord = () => apply(create, undefined, [null]);
/** An empty record with no prototype, shared and frozen. */
export const EMPTY = freeze(newRecord());

/** Defines `value` at `key` as plain data: no setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** Appends `value` to a list this module or its caller built. @param {unknown[]} list @param {unknown} value */
export const push = (list, value) => put(list, list.length, value);

/** The own string keys of a record this module or its caller built. @param {object} value @returns {string[]} */
export function keysOf(value) {
  const all = apply(ownKeys, undefined, [value]);
  /** @type {string[]} */ const keys = [];
  for (let i = 0; i < all.length; i++) if (typeof all[i] === 'string') push(keys, all[i]);
  return keys;
}

/** Array.isArray, but a revoked proxy is no list. @param {unknown} value @returns {value is unknown[]} */
export function isList(value) {
  try {
    return apply(isArray, undefined, [value]);
  } catch {
    return false;
  }
}

/** A copied record, or EMPTY for anything else. @param {unknown} value @returns {Record<string, unknown>} */
export const record = (value) => value !== null && typeof value === 'object' && !isList(value)
  ? /** @type {Record<string, unknown>} */ (value) : EMPTY;

/** An array index written the one way String writes it, else -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < 0xffffffff && `${index}` === key ? index : -1;
}

/** @param {PropertyDescriptor | undefined} entry */
const isData = (entry) => entry !== undefined && apply(hasOwnOf, undefined, [entry, 'value']);

/** @typedef {{ __proto__?: null, keys: string[], values: unknown[], list: boolean }} Read */

/** One read of `value`: own keys listed once, each described once. A list's items in index order when its keys and
 * length agree exactly; a record's own enumerable string-keyed data. Null when a trap throws or a list is not exact.
 * @param {object} value @returns {Read | null} */
function readOnce(value) {
  try {
    const list = apply(isArray, undefined, [value]), keys = apply(ownKeys, undefined, [value]);
    /** @type {Read} */ const read = { __proto__: null, keys: [], values: [], list };
    let length = -1, indexes = 0;
    /** @type {unknown[]} */ const items = [];
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], entry = apply(describe, undefined, [value, key]);
      if (!list) {
        if (typeof key !== 'string' || !isData(entry) || entry.enumerable !== true) continue;
        push(read.keys, key);
        push(read.values, entry.value);
      } else if (!isData(entry)) return null;
      else if (key === 'length') length = entry.value;
      else {
        const index = indexOf(key);
        if (index < 0) return null;
        put(items, index, entry.value);
        indexes++;
      }
    }
    if (!list) return read;
    if (!apply(isSafeInteger, undefined, [length]) || length < 0 || length > 0xffffffff) return null;
    if (keys.length !== length + 1 || indexes !== length || items.length > length) return null;
    read.values = items;
    return read;
  } catch {
    return null;
  }
}

/** A per-call copier: own data only, each object read once, a whole copy kept as one copy. An object met again inside
 * its own copy (a cycle), nesting past DEPTH, or work past STEPS copies as no value there. */
export function copier() {
  /** @type {WeakMap<object, Read | null>} */ const reads = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, unknown>} */ const copies = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, number>} */ const heights = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, boolean>} */ const open = construct(SavedWeakMap, []);
  let height = 0, cut = false, steps = 0;
  /** @param {unknown} value @param {number} depth @returns {unknown} */
  function copy(value, depth) {
    height = 0;
    if (typeof value === 'function') return undefined;
    if (value === null || typeof value !== 'object') return value;
    if (apply(weakHas, copies, [value])) {
      const tall = apply(weakGet, heights, [value]);
      if (depth + tall - 1 > DEPTH) return (cut = true, undefined);
      height = tall;
      return apply(weakGet, copies, [value]);
    }
    if (depth > DEPTH || apply(weakHas, open, [value]) || ++steps > STEPS) return (cut = true, undefined);
    if (!apply(weakHas, reads, [value])) apply(weakSet, reads, [value, readOnce(value)]);
    const read = /** @type {Read | null} */ (apply(weakGet, reads, [value]));
    if (read === null) return undefined;
    const to = read.list ? [] : newRecord(), outer = cut;
    let tallest = 0;
    cut = false;
    apply(weakSet, open, [value, true]);
    for (let i = 0; i < read.values.length; i++) {
      put(to, read.list ? i : read.keys[i], copy(read.values[i], depth + 1));
      if (height > tallest) tallest = height;
    }
    apply(weakDelete, open, [value]);
    if (!cut) {
      apply(weakSet, copies, [value, to]);
      apply(weakSet, heights, [value, tallest + 1]);
    }
    cut = cut || outer;
    height = tallest + 1;
    return to;
  }
  return (/** @type {unknown} */ value) => copy(value, 0);
}

/** Whether `list` holds `value`. @param {readonly unknown[]} list @param {unknown} value */
export function holds(list, value) {
  for (let i = 0; i < list.length; i++) if (list[i] === value) return true;
  return false;
}

/** A plain object with the own keys of `base`, then of `changes`, as data. @param {object} base
 * @param {object} [changes] */
export function overlay(base, changes = EMPTY) {
  const out = {}, before = keysOf(base), after = keysOf(changes);
  for (let i = 0; i < before.length; i++) put(out, before[i], /** @type {Record<string, unknown>} */ (base)[before[i]]);
  for (let i = 0; i < after.length; i++) put(out, after[i], /** @type {Record<string, unknown>} */ (changes)[after[i]]);
  return out;
}

/** @param {number} code */
const isLetter = (code) => code >= 97 && code <= 122;
/** @param {string} key a key name ([a-z][a-z0-9-]*) or one printable ASCII character */
function isKey(key) {
  if (key.length === 1) return apply(charCodeAt, key, [0]) >= 33 && apply(charCodeAt, key, [0]) <= 126;
  if (key.length === 0 || !isLetter(apply(charCodeAt, key, [0]))) return false;
  for (let i = 1; i < key.length; i++) {
    const code = apply(charCodeAt, key, [i]);
    if (!isLetter(code) && !(code >= 48 && code <= 57) && code !== 45) return false;
  }
  return true;
}

/** @typedef {import('./tui-flow.js').FlowPlan} FlowPlan */

/** A focus target of the plan, or undefined. @param {FlowPlan} flow @param {unknown} id */
export const targetOf = (flow, id) => typeof id === 'string' && hasOwn(flow.targets, id) ? flow.targets[id] : undefined;

/** The nearest pane sharing a row, else `blockId`. @param {FlowPlan} flow @param {string} blockId
 * @param {boolean} right */
export function horizontalTarget(flow, blockId, right) {
  const area = targetOf(flow, blockId).area, top = area[0], left = area[1], bottom = area[2], end = area[3];
  let target = blockId, gap = Infinity;
  for (let i = 0; i < flow.focusOrder.length; i++) {
    const id = flow.focusOrder[i], other = targetOf(flow, id);
    if (id === blockId || other === undefined) continue;
    const box = other.area;
    if (box[0] >= bottom || box[2] <= top) continue;
    const distance = right ? box[1] - end : left - box[3];
    if (distance >= 0 && distance < gap) {
      gap = distance;
      target = id;
    }
  }
  return target;
}

const MODIFIERS = ['ctrl', 'alt', 'shift', 'meta'];

/** A chord written one way: lower case, modifiers in MODIFIERS order, `Shift+=` as `+`; null for anything else.
 * @param {unknown} chord */
export function normalizeChord(chord) {
  if (typeof chord !== 'string') return null;
  const text = apply(lower, apply(trim, chord, []), []);
  /** @type {string[]} */ const parts = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (apply(charCodeAt, text, [i]) !== 43 || i === text.length - 1) continue;
    push(parts, apply(trim, apply(slice, text, [start, i]), []));
    start = i + 1;
  }
  let key = apply(trim, apply(slice, text, [start]), []);
  if (!isKey(key)) return null;
  /** @type {Record<string, boolean>} */ const held = newRecord();
  for (let i = 0; i < parts.length; i++) {
    let known = false;
    for (let j = 0; j < MODIFIERS.length; j++) if (MODIFIERS[j] === parts[i]) known = true;
    if (!known || held[parts[i]] === true) return null;
    put(held, parts[i], true);
  }
  if ((key === '=' || key === '+') && held.shift === true) {
    put(held, 'shift', false);
    key = '+';
  }
  let out = '';
  for (let j = 0; j < MODIFIERS.length; j++) if (held[MODIFIERS[j]] === true) out += `${MODIFIERS[j]}+`;
  return out + key;
}
