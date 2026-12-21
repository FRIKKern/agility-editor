// What taste-translate.js reads from its caller: the source document, the candidate, the options and the surface, all
// through one reader per call, beside page code that may replace a Reflect, Object, Array, Number or WeakMap member:
// each is taken here, at load, and called through the saved Reflect.apply. `data` reads an object's prototype, whether
// it is a list, its own keys and every key's descriptor once into one WeakMap memo, and copies it into a record with
// no prototype or a list written by index. Every own key is described, Symbol and non-enumerable ones included: a
// string key's data is copied with its own enumerability, so a read of it and Object.keys on the copy see what they
// saw on the caller's object; a Symbol key's value is read and dropped, as the check never names one. A failure is
// kept in the memo too, so an object met twice is read once and the memo is asked before a live check, and a cycle
// is no data. No getter, setter or prototype member runs; a callable is no data, refused before one of its traps fires.
// A list is an array whose keys are its own data `length` and exactly that many own data indexes, nothing else.
// Every visit, memo hits, primitives and omitted arguments included, and every own key is charged to this call's
// budget before a key is described; the depth is checked on each charge. A memo hit charges its whole first read
// again, so a shared object costs what reading it again would, and the check's own walks charge the same budget.
import { put } from './taste-translate-text.js';

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap, SavedSymbol = Symbol;
const apply = SavedReflect.apply, construct = SavedReflect.construct;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, create = SavedObject.create, hasOwn = SavedObject.hasOwn;
const isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger;
const OBJECT = SavedObject.prototype, ARRAY = SavedArray.prototype;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How many values, own keys, descriptors and check steps one call may spend. */
export const STEPS = 200000;
/** How deep a value may sit below an argument. */
export const DEPTH = 64;
/** The largest length a list may have. */
const MAX_LENGTH = 0xffffffff;
/** What a value that is no data reads as: a cycle, an accessor, a callable, a trap that throws, a lying list. */
export const BAD = SavedSymbol('not data');
/** What an object reads as while its own read is under way. */
const ACTIVE = SavedSymbol('active');

/** @typedef {{ kind: string, snap: unknown, weight: number, height: number }} Entry */

/** A canonical array index, else -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && `${index}` === key ? index : -1;
}

/** The own data descriptor at `key`, or null for none, an accessor or a trap that throws.
 * @param {object} value @param {PropertyKey} key @returns {PropertyDescriptor | null} */
function slotOf(value, key) {
  try {
    const slot = apply(describe, undefined, [value, key]);
    return slot !== undefined && apply(hasOwn, undefined, [slot, 'value']) ? slot : null;
  } catch {
    return null;
  }
}

/** A per-call reader of caller data. */
export function reader() {
  /** @type {WeakMap<object, Entry>} */ const memo = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, object>} */ const origins = construct(SavedWeakMap, []);
  // This call's budget and its stop: only this call's stop ends a read, and no trap's catch can meet it.
  const budget = { __proto__: null, steps: 0, height: 0, stop: { __proto__: null, message: '' } };

  /** @param {string} message @returns {never} */
  function halt(message) {
    budget.stop.message = message;
    throw budget.stop;
  }
  /** Charges `count` reads at `depth`, for a value read `below` levels under it, and halts past STEPS or DEPTH.
   * @param {number} count @param {number} depth @param {number} [below] */
  function charge(count, depth, below = 0) {
    budget.steps += count;
    if (budget.steps > STEPS) halt(`The input takes over ${STEPS} reads.`);
    if (depth + below > DEPTH) halt(`The input nests over ${DEPTH} deep.`);
  }
  /** The value's own keys, charged before one is described, or null. @param {object} value @param {number} depth
   * @returns {PropertyKey[] | null} */
  function keysOf(value, depth) {
    /** @type {PropertyKey[]} */ let keys;
    try {
      keys = apply(ownKeys, undefined, [value]);
    } catch {
      return null;
    }
    charge(keys.length, depth);
    return keys;
  }
  /** Reads one described value below `depth`, keeping the tallest child. @param {PropertyDescriptor} slot
   * @param {number} depth @param {{ height: number }} at */
  function child(slot, depth, at) {
    const value = data(slot.value, depth + 1);
    if (value !== BAD && budget.height + 1 > at.height) at.height = budget.height + 1;
    return value;
  }
  /** @param {object} value @param {number} depth */
  function readRecord(value, depth) {
    const keys = keysOf(value, depth);
    if (keys === null) return BAD;
    /** @type {Record<string, unknown>} */ const copy = apply(create, undefined, [null]);
    const at = { __proto__: null, height: keys.length > 0 ? 1 : 0 };
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      charge(1, depth + 1);
      const slot = slotOf(value, key);
      if (slot === null) return BAD;
      const read = child(slot, depth, at);
      if (read === BAD) return BAD;
      if (typeof key === 'string') put(copy, key, read, slot.enumerable === true);
    }
    budget.height = at.height;
    return copy;
  }
  /** Every key is `length` or an index below it, and the length an integer, before an item is described.
   * @param {object} value @param {number} depth */
  function readList(value, depth) {
    const keys = keysOf(value, depth);
    if (keys === null) return BAD;
    let named = false;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] === 'length') named = true;
      else if (indexOf(keys[i]) < 0) return BAD;
    }
    charge(1, depth + 1);
    const slot = named ? slotOf(value, 'length') : null;
    const length = slot === null ? BAD : slot.value;
    if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH
      || keys.length !== length + 1) return BAD;
    for (let i = 0; i < keys.length; i++) if (keys[i] !== 'length' && indexOf(keys[i]) >= length) return BAD;
    /** @type {unknown[]} */ const copy = [];
    const at = { __proto__: null, height: length > 0 ? 1 : 0 };
    for (let index = 0; index < length; index++) {
      charge(1, depth + 1);
      const item = slotOf(value, `${index}`);
      if (item === null) return BAD;
      const read = child(item, depth, at);
      if (read === BAD) return BAD;
      put(copy, index, read, item.enumerable === true);
    }
    budget.height = at.height;
    return copy;
  }
  /** The memo entry of `value`, its kind read once. @param {object} value @returns {Entry} */
  function entry(value) {
    let found = apply(weakGet, memo, [value]);
    if (found !== undefined) return found;
    found = /** @type {Entry} */ ({ __proto__: null, kind: '', snap: ACTIVE, weight: 0, height: 0 });
    apply(weakSet, memo, [value, found]);
    try {
      const list = apply(isArray, undefined, [value]), proto = apply(protoOf, undefined, [value]);
      found.kind = list ? (proto === ARRAY ? 'list' : '') : proto === OBJECT || proto === null ? 'record' : '';
    } catch {
      found.kind = '';
    }
    return found;
  }
  /** A snapshot of `value`, or BAD; charged as a visit at `depth`. @param {unknown} value @param {number} depth
   * @returns {unknown} */
  function data(value, depth) {
    charge(1, depth);
    budget.height = 0;
    if (typeof value === 'function') return BAD;
    if (value === null || typeof value !== 'object') return value;
    // The memo first: an object read once, or refused once, is never asked again, so a trap cannot change it.
    const seen = apply(weakGet, memo, [value]);
    if (seen !== undefined && seen.snap !== ACTIVE) {
      charge(seen.weight, depth, seen.height);
      budget.height = seen.height;
      return seen.snap;
    }
    if (seen !== undefined) return BAD;
    const found = entry(value), start = budget.steps;
    const snap = found.kind === 'list' ? readList(value, depth) : found.kind === 'record' ? readRecord(value, depth)
      : BAD;
    found.snap = snap;
    found.weight = budget.steps - start;
    found.height = snap === BAD ? 0 : budget.height;
    if (snap === BAD) budget.height = 0;
    else apply(weakSet, origins, [snap, value]);
    return snap;
  }
  return {
    __proto__: null,
    /** @param {unknown} value */
    data: (value) => data(value, 0),
    /** Charges one step of the check's own walks over snapshots. */
    tick: () => charge(1, 0),
    /** The caller's object a snapshot was read from. @param {object} snap @returns {unknown} */
    origin: (snap) => apply(weakGet, origins, [snap]),
    /** Whether `error` is this call's own stop. @param {unknown} error */
    stopped: (error) => error === budget.stop,
    /** The message this call's stop carries. */
    why: () => budget.stop.message,
  };
}
