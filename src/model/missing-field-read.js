// The own-data reader missing-field.js reads the document's field list through: one per public call. The list is
// listed once and each entry's `name` described at most once; what an entry gave, its name or a refusal, is kept in
// a WeakMap and asked before any live check, so an entry met again costs one step and no trap. Every read, memo hits
// included, spends a step of STEPS and sits at most DEPTH deep; past either, or when a trap throws, the call stops
// with a token private to it, which no trap can throw. The built-ins it leans on are taken at load.
// Known limits: a list whose worst-case walk, three steps an index, is more than the budget left is walked by its
// own keys, so a proxy that leaves a configurable index out of ownKeys has that index skipped there; and a call
// past the budget lacks nothing (fieldGone is false), where main would read on.

const apply = Reflect.apply, describe = Reflect.getOwnPropertyDescriptor, define = Reflect.defineProperty;
const ownKeys = Reflect.ownKeys, hasOwn = Object.hasOwn, create = Object.create, isArray = Array.isArray;
const SavedWeakMap = WeakMap, weakGet = WeakMap.prototype.get, weakSet = WeakMap.prototype.set;
const charCodeAt = String.prototype.charCodeAt, SavedString = String;

/** Reads a call may spend, and how deep a value it reads may sit. */
export const STEPS = 1000000, DEPTH = 4;

/** Kept in this module, so no value a caller hands in can be taken for one of them. */
const NONE = Symbol('none'), VISITING = Symbol('visiting'), FAILED = Symbol('failed');
const FAILED_LIST = Symbol('failed list');

/** @typedef {{ ok: boolean, value: unknown }} Read */
/** @typedef {{ has: (fields: unknown, field: string, depth: number) => Read }} Reader */

/** @param {unknown} value @returns {PropertyDescriptor} */
const data = (value) => /** @type {PropertyDescriptor} */ (
  { __proto__: null, value, writable: true, enumerable: true, configurable: true });

/** The canonical index `key` names below `length`, or -1: '0', or digits with no leading zero. No regex runs, and
 * at most ten characters are looked at. @param {PropertyKey} key @param {number} length */
function indexOf(key, length) {
  if (typeof key !== 'string') return -1;
  const size = key.length;
  if (size === 0 || size > 10 || (size > 1 && apply(charCodeAt, key, [0]) === 48)) return -1;
  let index = 0;
  for (let i = 0; i < size; i++) {
    const digit = apply(charCodeAt, key, [i]) - 48;
    if (digit < 0 || digit > 9) return -1;
    index = index * 10 + digit;
  }
  return index < length ? index : -1;
}

/** `list`'s first `size` numbers in ascending order, merged bottom-up into fresh arrays; every read is checked
 * against its run's bound first, and no setter on Array.prototype sees a write.
 * @param {number[]} list @param {number} size @returns {number[]} */
function ascending(list, size) {
  let sorted = true;
  for (let at = 1; at < size && sorted; at++) sorted = list[at - 1] < list[at];
  if (sorted) return list;
  let from = list, to = /** @type {number[]} */ ([]);
  for (let width = 1; width < size; width *= 2) {
    for (let low = 0; low < size; low += 2 * width) {
      const mid = low + width < size ? low + width : size, high = low + 2 * width < size ? low + 2 * width : size;
      let a = low, b = mid;
      for (let at = low; at < high; at++) {
        const left = a < mid && (b >= high || from[a] <= from[b]);
        define(to, at, data(left ? from[a++] : from[b++]));
      }
    }
    const swap = from;
    from = to;
    to = swap;
  }
  return from;
}

/** A reader for one call. @param {object} stop the call's private token @returns {Reader} */
function reader(stop) {
  const lists = new SavedWeakMap(), names = new SavedWeakMap(), slots = new SavedWeakMap();
  let steps = 0;
  /** Spends `count` steps at `depth`, before the read they pay for. @param {number} count @param {number} depth */
  const spend = (count, depth) => {
    steps += count;
    if (steps > STEPS || depth > DEPTH) throw stop;
  };

  /** The own data at `key`, or NONE when absent, an accessor or, with `listed`, not enumerable; a throwing trap
   * stops the call. @param {object} value @param {string} key @param {boolean} listed @param {number} depth */
  function slot(value, key, listed, depth) {
    spend(1, depth);
    /** @type {PropertyDescriptor | undefined} */ let found;
    try {
      found = describe(value, key);
    } catch {
      throw stop;
    }
    return found === undefined || !hasOwn(found, 'value') || (listed && found.enumerable !== true) ? NONE
      : found.value;
  }

  /** @param {object} entry @param {number} depth */
  function readName(entry, depth) {
    /** @type {boolean} */ let array;
    try {
      array = isArray(entry);
    } catch {
      throw stop;
    }
    return array ? NONE : slot(entry, 'name', true, depth + 1);
  }

  /** An entry's own enumerable `name`, or NONE: null, a primitive or an array holds none.
   * @param {unknown} entry @param {number} depth */
  function name(entry, depth) {
    spend(1, depth);
    if (entry === null || typeof entry !== 'object') return NONE;
    const known = apply(weakGet, names, [entry]);
    if (known !== undefined) {
      if (known === FAILED || known === VISITING) throw stop;
      return known;
    }
    apply(weakSet, names, [entry, VISITING]);
    /** @type {unknown} */ let out = FAILED;
    try {
      const got = readName(entry, depth);
      out = got === undefined ? NONE : got;
    } finally {
      apply(weakSet, names, [entry, out]);
    }
    return out;
  }

  /** The list's length, when the budget left covers walking every index as main does at its worst, three steps an
   * index (the slot, the entry and its name); else its present indices below that length, ascending; or
   * FAILED_LIST. The length is a whole uint32 read a level down before any key is listed; every key is charged
   * before any entry is described.
   * @param {object} list @param {number} depth @returns {number | number[] | symbol} */
  function readList(list, depth) {
    /** @type {boolean} */ let array;
    try {
      array = isArray(list);
    } catch {
      spend(1, depth + 1);
      throw stop;
    }
    if (!array) {
      // A list refused before its length is read still pays for that length, a level down, and is never listed.
      spend(1, depth + 1);
      return FAILED_LIST;
    }
    const length = slot(list, 'length', false, depth + 1);
    if (typeof length !== 'number' || length >>> 0 !== length) return FAILED_LIST;
    spend(1, depth);
    /** @type {PropertyKey[]} */ let keys;
    try {
      keys = ownKeys(list);
    } catch {
      throw stop;
    }
    const count = keys.length;
    spend(count, depth);
    if (3 * length <= STEPS - steps) return length;
    /** @type {number[]} */ const found = [];
    let size = 0;
    for (let at = 0; at < count; at++) {
      const index = indexOf(keys[at], length);
      if (index >= 0) define(found, size++, data(index));
    }
    return ascending(found, size);
  }

  /** @param {unknown} fields @param {number} depth @returns {number | number[] | symbol} */
  function list(fields, depth) {
    spend(1, depth);
    if (fields === null || typeof fields !== 'object') return FAILED_LIST;
    const known = apply(weakGet, lists, [fields]);
    if (known !== undefined) {
      // A list met again still pays for its length, a level down, as a fresh one does.
      spend(1, depth + 1);
      return known === VISITING ? FAILED_LIST : known;
    }
    apply(weakSet, lists, [fields, VISITING]);
    /** @type {number | number[] | symbol} */ let out = FAILED_LIST;
    try {
      out = readList(fields, depth);
    } finally {
      apply(weakSet, lists, [fields, out]);
    }
    return out;
  }

  /** Whether `fields` holds an entry named `field`, in index order, as a record with no prototype: ok is false when
   * `fields` is no list or its length cannot be read.
   * @param {unknown} fields @param {string} field @param {number} depth @returns {Read} */
  function has(fields, field, depth) {
    const order = list(fields, depth);
    if (typeof order === 'symbol') return /** @type {Read} */ ({ __proto__: null, ok: false, value: undefined });
    const dense = typeof order === 'number', size = dense ? order : order.length, from = /** @type {object} */ (fields);
    let entries = apply(weakGet, slots, [from]);
    if (entries === undefined) apply(weakSet, slots, [from, (entries = [])]);
    let value = false;
    for (let at = 0; at < size && !value; at++) {
      // An index described in an earlier walk of this call is taken from the memo, for the same step; one that
      // failed is marked FAILED before the stop leaves, so a retry in the same call meets no trap again.
      let entry;
      if (at < entries.length) {
        spend(1, depth + 1);
        entry = entries[at];
        if (entry === FAILED) throw stop;
      } else {
        define(entries, at, data(FAILED));
        entry = slot(from, SavedString(dense ? at : /** @type {number[]} */ (order)[at]), true, depth + 1);
        define(entries, at, data(entry));
      }
      value = name(entry, depth + 1) === field;
    }
    return /** @type {Read} */ ({ __proto__: null, ok: true, value });
  }

  return /** @type {Reader} */ ({ __proto__: null, has });
}

/** Runs `work` with a fresh reader; a call that runs past STEPS or DEPTH, or meets a throwing trap, reads as `spent`.
 * @template T @param {(read: Reader) => T} work @param {T} spent @returns {T} */
export function withReader(work, spent) {
  const stop = create(null);
  try {
    return work(reader(stop));
  } catch (error) {
    if (error === stop) return spent;
    throw error;
  }
}
