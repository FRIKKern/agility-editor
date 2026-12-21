// What binding.js reads from a caller's block, section, doc and schema, as own data, beside page code that may replace
// a Reflect, Object, Array, Number or WeakMap member: each is taken here, at load, and called through the saved
// Reflect.apply. One reader serves one call, across all its arguments. It reads an object's own keys and each own
// key's descriptor once, into one WeakMap memo, and caches an object a trap makes unreadable as unreadable too. No
// getter, setter or prototype member runs: an accessor or a non-enumerable key supplies nothing. A callable is never
// a record or a list, so none of its traps fires. Every visit, memo hits and primitives included, and every own key
// is charged to this call's budget before any descriptor is read; a memo hit charges its keys again.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap, SavedSymbol = Symbol;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const create = SavedObject.create, hasOwn = SavedObject.hasOwn, isArray = SavedArray.isArray;
const setProto = SavedReflect.setPrototypeOf;
const isInteger = SavedNumber.isInteger, weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How many values and own keys one call may read from its caller. */
export const STEPS = 250000;
/** How deep a value may sit under the argument it was reached from: a field path and its live value's nesting. */
export const DEPTH = 64;
/** The largest length a list may have. */
const MAX_LENGTH = 0xffffffff;
/** What a key with no own enumerable data reads as, apart from an own data property whose value is undefined. */
export const MISSING = SavedSymbol('missing');
/** What an object that cannot be read as a record or a dense list reads as. */
export const UNREAD = SavedSymbol('unread');
const RECORD = 1, LIST = 2, NONE = 3, UNREADABLE = 4, SPARSE = 5;
/** @typedef {typeof UNREAD} Unread */

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** A list of our own with no prototype, so no Array.prototype member is ever reached through it.
 * @template T @param {T[]} list @returns {T[]} */
export function bare(list) {
  apply(setProto, undefined, [list, null]);
  return list;
}

/** @template T @param {T[]} list @param {T} value */
export const push = (list, value) => put(list, list.length, value);

/** @typedef {{ keys: string[], values: Record<string, unknown> }} Data */
/** @typedef {{ kind: number, data: Data | null, weight: number }} Entry */

/** A record with no keys: what a primitive, a callable or a list reads as. */
const EMPTY = /** @type {Data} */ ({ __proto__: null, keys: bare([]), values: create(null) });

/** The own value at `key` of data this module read, or MISSING. @param {Data | null} data @param {string} key */
export function at(data, key) {
  return data !== null && apply(hasOwn, undefined, [data.values, key]) ? data.values[key] : MISSING;
}

/** A canonical array index, else -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && `${index}` === key ? index : -1;
}

/** An own enumerable data property's value, else MISSING. @param {object} value @param {PropertyKey} key */
function own(value, key) {
  const slot = apply(describe, undefined, [value, key]);
  return slot !== undefined && slot.enumerable === true && apply(hasOwn, undefined, [slot, 'value'])
    ? slot.value : MISSING;
}

/** A per-call reader: `visit` charges a value, `record` and `list` read one as own data, once. */
export function reader() {
  /** @type {WeakMap<object, Entry>} */ const memo = construct(SavedWeakMap, []);
  // This call's budget and its stop: only this call's stop ends a read, and the reader's own catch rethrows it.
  const budget = { __proto__: null, steps: 0, stop: { __proto__: null, message: '' } };

  /** @param {string} message @returns {never} */
  function halt(message) {
    budget.stop.message = message;
    throw budget.stop;
  }
  /** @param {number} count */
  function charge(count) {
    budget.steps += count;
    if (budget.steps > STEPS) halt(`The binding input is over ${STEPS} reads.`);
  }
  /** Charges one visit, then checks its depth before anything about the value is looked at. @param {number} depth */
  function visit(depth) {
    charge(1);
    if (depth > DEPTH) halt(`The binding input nests over ${DEPTH} deep.`);
  }
  /** A list's shown items, by index, and whether it is dense; null for a list that lies about its keys or length.
   * A hole, a hidden slot or an accessor supplies nothing and makes the list not dense.
   * @param {object} value @param {PropertyKey[]} keys @returns {{ data: Data, dense: boolean } | null} */
  function listOf(value, keys) {
    let named = false;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] === 'length') named = true;
      else if (indexOf(keys[i]) < 0) return null;
    }
    // `length` is not enumerable, so it is read by its own descriptor, once, never through `own`'s enumerable test.
    const slot = named ? apply(describe, undefined, [value, 'length']) : undefined;
    const size = slot !== undefined && apply(hasOwn, undefined, [slot, 'value']) ? slot.value : MISSING;
    if (typeof size !== 'number' || !apply(isInteger, undefined, [size]) || size < 0 || size > MAX_LENGTH) return null;
    for (let i = 0; i < keys.length; i++) if (keys[i] !== 'length' && indexOf(keys[i]) >= size) return null;
    // With no hole, items are read in index order; with one, only the own keys already charged are read.
    // `full` picks the walk once; `dense` only records a hole, so a hidden slot never switches the walk midway.
    const full = keys.length === size + 1;
    let dense = full;
    const data = /** @type {Data} */ ({ __proto__: null, keys: bare([]), values: create(null) });
    for (let i = 0, end = full ? size : keys.length; i < end; i++) {
      const key = full ? `${i}` : keys[i];
      const item = key === 'length' ? MISSING : own(value, key);
      if (item === MISSING) {
        if (key !== 'length') dense = false;
        continue;
      }
      push(data.keys, /** @type {string} */ (key));
      put(data.values, key, item);
    }
    return /** @type {{ data: Data, dense: boolean }} */ ({ __proto__: null, data, dense });
  }
  /** @param {object} value @param {PropertyKey[]} keys @returns {Data} */
  function recordOf(value, keys) {
    const data = /** @type {Data} */ ({ __proto__: null, keys: bare([]), values: create(null) });
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') continue;
      const item = own(value, key);
      if (item === MISSING) continue;
      push(data.keys, key);
      put(data.values, key, item);
    }
    return data;
  }
  /** The memo entry of a value already visited; none for a primitive or a callable. @param {unknown} value
   * @returns {Entry | null} */
  function entry(value) {
    if (value === null || typeof value !== 'object') return null;
    const found = apply(weakGet, memo, [value]);
    if (found !== undefined) {
      charge(found.weight);
      return found;
    }
    const read = /** @type {Entry} */ ({ __proto__: null, kind: UNREADABLE, data: null, weight: 0 });
    apply(weakSet, memo, [value, read]);
    try {
      const list = apply(isArray, undefined, [value]);
      const keys = apply(ownKeys, undefined, [value]);
      read.weight = keys.length;
      charge(keys.length);
      const items = list ? listOf(value, keys) : null;
      const data = list ? items?.data ?? null : recordOf(value, keys);
      read.kind = data === null ? NONE : !list ? RECORD : items?.dense ? LIST : SPARSE;
      read.data = data;
    } catch (error) {
      if (error === budget.stop) throw error;
    }
    return read;
  }
  return {
    visit,
    halt,
    /** A record's own data, visited at `depth`: EMPTY for a primitive, a callable or a list, null when unreadable.
     * @param {unknown} value @param {number} depth @returns {Data | null} */
    record(value, depth) {
      visit(depth);
      const found = entry(value);
      if (found === null || found.kind === LIST || found.kind === SPARSE || found.kind === NONE) return EMPTY;
      return found.kind === RECORD ? found.data : null;
    },
    /** A dense list's own items, by index, visited at `depth`; null for anything else. @param {unknown} value
     * @param {number} depth @returns {Data | null} */
    list(value, depth) {
      visit(depth);
      const found = entry(value);
      return found !== null && found.kind === LIST ? found.data : null;
    },
    /** A list's shown items, by index, visited at `depth`: a hole or a hidden slot is skipped, not refused; null
     * for anything that is no list. @param {unknown} value @param {number} depth @returns {Data | null} */
    shown(value, depth) {
      visit(depth);
      const found = entry(value);
      return found !== null && (found.kind === LIST || found.kind === SPARSE) ? found.data : null;
    },
    /** An object's own data and whether it is a list, visited at `depth`: null for a primitive or a callable, UNREAD
     * for a list that is not dense or an object a trap makes unreadable. @param {unknown} value @param {number} depth
     * @returns {{ list: boolean, data: Data } | null | Unread} */
    object(value, depth) {
      visit(depth);
      const found = entry(value);
      if (found === null) return null;
      if (found.data === null || found.kind === NONE || found.kind === SPARSE) return UNREAD;
      return /** @type {{ list: boolean, data: Data }} */ ({ __proto__: null, list: found.kind === LIST,
        data: found.data });
    },
    /** Whether `error` is this call's own stop. @param {unknown} error */
    stopped: (/** @type {unknown} */ error) => error === budget.stop,
    /** The message this call's stop carries. */
    why: () => budget.stop.message,
  };
}
