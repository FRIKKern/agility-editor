// What field-schema.js reads from a caller's schemas, blocks, renames, ledger, options and plan, as JSON data, beside
// page code that may replace a Reflect, Object, Array, Number or WeakMap member: each is taken here, at load, and
// called through the saved Reflect.apply. One reader serves one call and every argument of it. `json` reads an
// object's prototype, whether it is a list, its own keys and each key's descriptor once, into one WeakMap memo, and
// copies it into a record with no prototype or a list written by index. A failure is kept there too, so an object
// met twice is read once, and a cycle is no JSON. No getter, setter or prototype member runs; a callable is no JSON,
// refused before any of its traps can fire.
// Every visit, memo hits and primitives included, and every own key is charged to this call's budget before any
// key is described, and the depth is checked on each charge. A memo hit charges its whole first read again and the
// levels it read below itself, none for a leaf or an empty record or list, so a shared object costs what reading it
// again would.
import { put } from './field-schema-data.js';

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap, SavedSymbol = Symbol;
const apply = SavedReflect.apply, construct = SavedReflect.construct;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, create = SavedObject.create, hasOwn = SavedObject.hasOwn;
const isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger, isFinite = SavedNumber.isFinite;
const OBJECT = SavedObject.prototype, ARRAY = SavedArray.prototype;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How many values, own keys and descriptors one call may read from its caller. */
export const STEPS = 500000;
/** How deep a value may sit below an argument. */
export const DEPTH = 64;
/** The largest length a list may have. */
const MAX_LENGTH = 0xffffffff;
/** What a value that is no JSON reads as: a cycle, an accessor, a callable, a trap that throws, a lying list. */
export const BAD = SavedSymbol('not JSON');
/** What a key with no own descriptor reads as, apart from an own data property whose value is undefined. */
const MISSING = SavedSymbol('missing');
/** What a key reads as when a trap throws on its descriptor. */
const UNREADABLE = SavedSymbol('unreadable');
/** What an object reads as while its own read is under way. */
const ACTIVE = SavedSymbol('active');

/** @typedef {{ kind: string, snap: unknown, weight: number, height: number }} Entry */

/** A canonical array index, else -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && `${index}` === key ? index : -1;
}

/** The descriptor read by the saved describe: MISSING for none, UNREADABLE when a trap throws.
 * @param {object} value @param {string} key @returns {PropertyDescriptor | symbol} */
function slotOf(value, key) {
  try {
    const slot = apply(describe, undefined, [value, key]);
    return slot === undefined ? MISSING : slot;
  } catch {
    return UNREADABLE;
  }
}

/** An enumerable data descriptor's value; BAD for an accessor, a hidden key or one that cannot be read.
 * @param {PropertyDescriptor | symbol} slot */
function dataOf(slot) {
  if (typeof slot === 'symbol' || slot.enumerable !== true || !apply(hasOwn, undefined, [slot, 'value'])) return BAD;
  return slot.value;
}

/** A per-call reader of JSON data. */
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
    if (budget.steps > STEPS) halt(`The input is over ${STEPS} reads.`);
    if (depth + below > DEPTH) halt(`The input nests over ${DEPTH} deep.`);
  }
  /** The value's own keys, charged before any is described, or null. @param {object} value @param {number} depth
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
  /** @param {object} value @param {number} depth */
  function readRecord(value, depth) {
    const keys = keysOf(value, depth);
    if (keys === null) return BAD;
    /** @type {Record<string, unknown>} */ const copy = apply(create, undefined, [null]);
    let height = keys.length > 0 ? 1 : 0;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') return BAD;
      charge(1, depth + 1);
      const slot = slotOf(value, key);
      // A key listed with no descriptor is no property; an own undefined is one, and no JSON.
      if (slot === MISSING) continue;
      const data = dataOf(slot);
      const child = data === BAD ? BAD : json(data, depth + 1);
      if (child === BAD) return BAD;
      if (budget.height + 1 > height) height = budget.height + 1;
      put(copy, key, child);
    }
    budget.height = height;
    return copy;
  }
  /** Every key is `length` or an index below it, and the length an integer, before any item is described.
   * @param {object} value @param {number} depth */
  function readList(value, depth) {
    const keys = keysOf(value, depth);
    if (keys === null) return BAD;
    let named = false;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] === 'length') named = true;
      else if (indexOf(keys[i]) < 0) return BAD;
    }
    const slot = named ? slotOf(value, 'length') : MISSING;
    const length = typeof slot === 'symbol' || !apply(hasOwn, undefined, [slot, 'value']) ? BAD : slot.value;
    if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH
      || keys.length !== length + 1) return BAD;
    for (let i = 0; i < keys.length; i++) if (keys[i] !== 'length' && indexOf(keys[i]) >= length) return BAD;
    /** @type {unknown[]} */ const copy = [];
    let height = length > 0 ? 1 : 0;
    for (let index = 0; index < length; index++) {
      charge(1, depth + 1);
      const item = slotOf(value, `${index}`);
      const data = item === MISSING ? BAD : dataOf(item);
      const child = data === BAD ? BAD : json(data, depth + 1);
      if (child === BAD) return BAD;
      if (budget.height + 1 > height) height = budget.height + 1;
      put(copy, index, child);
    }
    budget.height = height;
    return copy;
  }
  /** @param {object} value @returns {Entry} */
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
  /** A snapshot of `value` as JSON, or BAD; charged as a visit at `depth`. @param {unknown} value
   * @param {number} depth @returns {unknown} */
  function json(value, depth) {
    charge(1, depth);
    budget.height = 0;
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') return apply(isFinite, undefined, [value]) ? value : BAD;
    if (typeof value !== 'object') return BAD;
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
    json,
    /** Charges one visit of a value read as no snapshot, such as an ID or an omitted argument.
     * @param {number} depth */
    visit: (depth) => charge(1, depth),
    /** Whether `value`'s prototype is Object.prototype or none and it is no list: read once, with the memo.
     * @param {unknown} value */
    plain: (value) => value !== null && typeof value === 'object' && entry(value).kind === 'record',
    /** The caller's object a snapshot was read from. @param {object} snap @returns {unknown} */
    origin: (snap) => apply(weakGet, origins, [snap]),
    /** Whether `error` is this call's own stop. @param {unknown} error */
    stopped: (error) => error === budget.stop,
    /** The message this call's stop carries. */
    why: () => budget.stop.message,
  };
}
