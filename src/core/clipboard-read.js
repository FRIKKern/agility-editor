// The one read of what a clipboard call is handed. It runs beside page code that may replace a Reflect, Object,
// Array, Number, JSON, Set, WeakMap or RegExp member, or plant a getter, setter or key on Object.prototype or
// Array.prototype, so every built-in it uses is taken here, at load, and called through the saved Reflect.apply.
// Within one call each object is read once, through one memo shared by all of the call's arguments: its prototype,
// whether it is a list, its own keys, then each key's descriptor, once. No getter runs, no prototype supplies a
// value and a proxy cannot answer twice. A trap that throws is the clipboard's own TypeError, never what it threw.

const apply = Reflect.apply, construct = Reflect.construct, define = Reflect.defineProperty;
const ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor, protoOf = Reflect.getPrototypeOf;
const hasOwn = Object.hasOwn, isArray = Array.isArray, finite = Number.isFinite, isInteger = Number.isInteger;
const isSafeInteger = Number.isSafeInteger, OBJECT = Object.prototype, ARRAY = Array.prototype;
const SavedTypeError = TypeError, SavedWeakMap = WeakMap, SavedWeakSet = WeakSet;
const memoGet = WeakMap.prototype.get, memoSet = WeakMap.prototype.set;
const isActive = WeakSet.prototype.has, enter = WeakSet.prototype.add, leave = WeakSet.prototype.delete;
const setValues = Set.prototype.values;
const setNext = /** @type {Iterator<unknown>} */ (apply(setValues, construct(Set, []), [])).next;
const MAX_LENGTH = 0xffffffff, MAX_DEPTH = 128, MAX_STEPS = 0x100000;
/** @type {Record<string, boolean>} */ const UNSAFE = { __proto__: null, constructor: true, prototype: true };
put(UNSAFE, '__proto__', true);

/** What a record has no own key for: never a string, so no key, not even '', can stand in for it. */
export const ABSENT = Symbol('absent');

/** @param {string} reason @returns {never} */
export function invalid(reason) {
  throw construct(SavedTypeError, [`Invalid Agility clipboard: ${reason}`]);
}

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}

/** Whether a value built here has `key` as its own. @param {object} record @param {PropertyKey} key */
export const has = (record, key) => apply(hasOwn, undefined, [record, key]);

/** The own value at `key` of a value built here; a key it lacks never reaches a prototype.
 * @param {object} record @param {string} key @returns {unknown} */
export const own = (record, key) => has(record, key) ? /** @type {Record<string, unknown>} */ (record)[key] : undefined;

/** One object read once: its prototype, whether it is a list, how many own keys it has (symbols too), and each
 * string key's descriptor, undefined where a proxy listed a key it then did not describe.
 * @typedef {{ proto: object | null, list: boolean, count: number, symbols: number, names: string[],
 *   slots: Record<string, PropertyDescriptor | undefined> }} Raw */
/** One call: what it read, the values it is inside, and how many values of the caller's it has visited.
 * @typedef {{ memo: WeakMap<object, Raw | null>, active: WeakSet<object>, steps: number }} Call */

/** @returns {Call} */
export const startCall = () => ({ memo: construct(SavedWeakMap, []), active: construct(SavedWeakSet, []), steps: 0 });

/** Counts one visit to a value of the caller's, a primitive too; past the budget the call is refused, never cut
 * short. @param {Call} call */
function step(call) {
  if (++call.steps > MAX_STEPS) invalid('the input is too large to read');
}

/** `value` read once per call. When `charged`, each own key, a symbol too, counts as a visit before it is read;
 * past the budget the call is refused outside the trap guard, so no trap error can hide it.
 * @param {Call} call @param {object} value @param {string} reason @param {boolean} [charged] */
function read(call, value, reason, charged = true) {
  /** @type {Raw | null | undefined} */ let raw = apply(memoGet, call.memo, [value]);
  if (raw === undefined) {
    raw = null;
    let over = false;
    try {
      const proto = apply(protoOf, undefined, [value]), list = apply(isArray, undefined, [value]);
      /** @type {PropertyKey[]} */ const keys = apply(ownKeys, undefined, [value]);
      /** @type {Raw} */
      const next = { proto, list, count: keys.length, symbols: 0, names: [], slots: { __proto__: null } };
      for (let i = 0; i < keys.length && !over; i++) {
        const key = keys[i];
        if (charged && ++call.steps > MAX_STEPS) over = true;
        else if (typeof key !== 'string') next.symbols++;
        else {
          put(next.names, next.names.length, key);
          put(next.slots, key, apply(describe, undefined, [value, key]));
        }
      }
      raw = next;
    } catch { /* unreadable: refused below */ }
    if (over) invalid('the input is too large to read');
    apply(memoSet, call.memo, [value, raw]);
  }
  if (raw === null) invalid(reason);
  return raw;
}

/** The data at a listed key; a missing descriptor, an accessor or (when asked) a hidden key is refused.
 * @param {Raw} raw @param {string} key @param {string} reason @param {boolean} enumerable */
function data(raw, key, reason, enumerable) {
  const slot = raw.slots[key];
  if (slot === undefined || !has(slot, 'value') || (enumerable && slot.enumerable !== true)) invalid(reason);
  return slot.value;
}

/** An array index written the one way String writes it, or -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && `${index}` === key ? index : -1;
}

/** A list's own length, when it holds exactly the indices below it and nothing else: every own key is counted,
 * symbols, accessors and keys a proxy did not describe too. @param {Raw} raw @param {string} reason */
function exactLength(raw, reason) {
  const slot = has(raw.slots, 'length') ? raw.slots.length : undefined;
  const length = slot !== undefined && has(slot, 'value') ? slot.value : -1;
  if (!raw.list || typeof length !== 'number' || !apply(isSafeInteger, undefined, [length]) || length < 0 ||
    length > MAX_LENGTH || raw.count !== length + 1) invalid(reason);
  let indexes = 0;
  for (let i = 0; i < raw.names.length; i++) {
    const name = raw.names[i];
    if (name === 'length') continue;
    const index = indexOf(name);
    if (index < 0 || index >= length) invalid(reason);
    indexes++;
  }
  if (indexes !== length) invalid(reason);
  return length;
}

/** The own data at `key` of a caller's record, or ABSENT: a value that is no object has no keys.
 * @param {Call} call @param {unknown} value @param {string} key @param {string} reason */
export function field(call, value, key, reason) {
  if (value === null || typeof value !== 'object') return ABSENT;
  const raw = read(call, value, reason);
  if (!has(raw.slots, key)) return ABSENT;
  step(call);
  return data(raw, key, reason, false);
}

/** Whether a caller's value is a list, read once. @param {Call} call @param {unknown} value @param {string} reason */
export const isList = (call, value, reason) =>
  value !== null && typeof value === 'object' && read(call, value, reason).list;

/** A caller's list, read exactly: every index below its length an enumerable data property, and nothing else.
 * @param {Call} call @param {unknown} value @param {string} reason @returns {unknown[]} */
export function listOf(call, value, reason) {
  if (!isList(call, value, reason)) invalid(reason);
  const raw = read(call, /** @type {object} */ (value), reason), length = exactLength(raw, reason);
  /** @type {unknown[]} */ const items = [];
  for (let i = 0; i < length; i++) {
    step(call);
    put(items, i, data(raw, `${i}`, reason, true));
  }
  return items;
}

/** The string ids a list or a Set holds, as keys of a record with no prototype. A Set is walked by the Set
 * iterator saved at load, so neither its own `values` nor a replaced iterator decides anything.
 * @param {Call} call @param {unknown} value @returns {Record<string, true>} */
export function idsOf(call, value) {
  /** @type {Record<string, true>} */ const ids = { __proto__: null };
  const reason = 'expected existing ids as a list or a Set';
  if (value === undefined || value === null) return ids;
  /** @type {Iterator<unknown> | undefined} */ let walk;
  if (!isList(call, value, reason)) {
    try {
      walk = apply(setValues, value, []);
    } catch {
      invalid(reason);
    }
  }
  const items = walk ? [] : listOf(call, value, reason);
  for (let i = 0; i < items.length; i++) {
    const id = items[i];
    if (typeof id === 'string') put(ids, id, true);
  }
  for (let next = walk && apply(setNext, walk, []); next && !next.done; next = apply(setNext, walk, [])) {
    step(call);
    if (typeof next.value === 'string') put(ids, next.value, true);
  }
  return ids;
}

/** The names in code-unit order, merged bottom-up into fresh lists. @param {string[]} names */
function sorted(names) {
  const size = names.length;
  let from = names;
  for (let width = 1; width < size; width *= 2) {
    /** @type {string[]} */ const to = [];
    for (let start = 0; start < size; start += 2 * width) {
      const mid = start + width < size ? start + width : size, end = mid + width < size ? mid + width : size;
      for (let i = start, j = mid; i < mid || j < end;) {
        put(to, to.length, j >= end || (i < mid && from[i] < from[j]) ? from[i++] : from[j++]);
      }
    }
    from = to;
  }
  return from;
}

/** A copy of JSON data, objects in key order: no accessor or toJSON runs. A shared value is read once and copied
 * at each place it sits; each visit counts when `charged`, so a chain of shared lists cannot grow the work past
 * the budget. Text the clipboard parsed itself is not the caller's work and is never charged.
 * @param {Call} call @param {unknown} value @param {number} depth @param {boolean} charged @returns {unknown} */
export function copyJson(call, value, depth, charged) {
  if (charged) step(call);
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number' && apply(finite, undefined, [value])) return value;
  if (typeof value !== 'object') invalid('expected a JSON value');
  const raw = read(call, value, 'unreadable JSON data', charged);
  if (raw.list ? raw.proto !== ARRAY : raw.proto !== OBJECT && raw.proto !== null)
    invalid('expected a plain JSON object or array');
  if (apply(isActive, call.active, [value])) invalid('JSON data must be acyclic');
  if (depth >= MAX_DEPTH) invalid('JSON data is nested too deeply');
  if (raw.symbols) invalid('JSON keys must be strings');
  apply(enter, call.active, [value]);
  const reason = 'expected an enumerable JSON data property';
  /** @type {unknown[] | Record<string, unknown>} */ let copy;
  if (raw.list) {
    const length = exactLength(raw, 'expected a dense JSON array');
    copy = [];
    for (let i = 0; i < length; i++) put(copy, i, copyJson(call, data(raw, `${i}`, reason, true), depth + 1, charged));
  } else {
    const names = sorted(raw.names);
    copy = {};
    for (let i = 0; i < names.length; i++) {
      if (UNSAFE[names[i]] === true) invalid('unsafe JSON key');
      put(copy, names[i], copyJson(call, data(raw, names[i], reason, true), depth + 1, charged));
    }
  }
  apply(leave, call.active, [value]);
  return copy;
}
