// What binding-picker.js reads from a caller's state, cursor and action, as own data, with every built-in taken at
// load. One reader serves all three arguments of a call: it lists each object's own keys once and describes each key
// once, into a copy memoised in one WeakMap, so an object met twice (an alias, or the same object in two arguments) is
// read once. Records copy onto a null prototype. A list copies only when its own `length` is a whole number from 0 to
// 2^32 - 1 and its own keys are exactly that many index data keys below it plus `length`; anything else is no value.
// A getter never runs, an object a trap makes unreadable (a revoked or throwing proxy) copies as no value, and an
// object met inside its own copy (a cycle) copies as no value there. Every value met and every own key listed counts
// one step against STEPS, and a copy nests at most DEPTH deep: past either the call throws a RangeError.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap, SavedRangeError = RangeError, SavedTypeError = TypeError;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const create = SavedObject.create, hasOwn = SavedObject.hasOwn;
const isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set, weakHas = SavedWeakMap.prototype.has;

/** How many values and own keys one call may read from its caller. */
export const STEPS = 250000;
/** How deep a copy may nest. */
export const DEPTH = 512;

/** A TypeError of ours, made by the saved constructor. @param {string} message @returns {never} */
export function refuse(message) {
  throw construct(SavedTypeError, [`binding picker: ${message}`]);
}

/** A copied record: an object that is no list. @param {unknown} value @returns {value is Record<string, unknown>} */
export const isRecord = (value) => value !== null && typeof value === 'object' && !isList(value);

/** A copied list of records, else no value. @param {unknown} value @returns {value is Record<string, unknown>[]} */
export function isRecordList(value) {
  if (!isList(value)) return false;
  const list = /** @type {unknown[]} */ (value);
  for (let i = 0; i < list.length; i++) if (!isRecord(list[i])) return false;
  return true;
}

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** Array.isArray, but a revoked proxy is no list. @param {unknown} value @returns {value is unknown[]} */
function isList(value) {
  try {
    return apply(isArray, undefined, [value]);
  } catch {
    return false;
  }
}

/** An array index written the one way String writes it, else -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < 0xffffffff && `${index}` === key ? index : -1;
}

/** @param {object} value @returns {PropertyKey[] | null} */
function keysOf(value) {
  try {
    return apply(ownKeys, undefined, [value]);
  } catch {
    return null;
  }
}

/** @param {object} value @param {PropertyKey} key @returns {{ entry: PropertyDescriptor | undefined } | null} */
function entryOf(value, key) {
  try {
    return /** @type {{ entry: PropertyDescriptor | undefined }} */ ({ __proto__: null,
      entry: apply(describe, undefined, [value, key]) });
  } catch {
    return null;
  }
}

/** @param {PropertyDescriptor | undefined} entry */
const isData = (entry) => entry !== undefined && apply(hasOwn, undefined, [entry, 'value']);

/** The list's own items in index order when its keys and length agree exactly, else null.
 * @param {PropertyKey[]} keys @param {(PropertyDescriptor | undefined)[]} entries */
function itemsOf(keys, entries) {
  let length = -1, at = -1;
  for (let i = 0; i < keys.length; i++) if (keys[i] === 'length') at = i;
  if (at >= 0 && isData(entries[at])) length = /** @type {PropertyDescriptor} */ (entries[at]).value;
  if (!apply(isInteger, undefined, [length]) || length < 0 || length > 0xffffffff) return null;
  if (keys.length !== length + 1) return null;
  /** @type {unknown[]} */ const items = [];
  let indexes = 0;
  for (let i = 0; i < keys.length; i++) {
    if (i === at) continue;
    const index = indexOf(keys[i]), entry = entries[i];
    if (index < 0 || index >= length || !isData(entry)) return null;
    put(items, index, /** @type {PropertyDescriptor} */ (entry).value);
    indexes++;
  }
  return indexes === length ? items : null;
}

/** Where a list's own `length` key sits and its descriptor, when that length is a whole number from 0 to 2^32 - 1
 * and every other own key is an index below it, exactly that many; else null. Only `length` is described.
 * @param {object} value @param {PropertyKey[]} keys
 * @returns {{ at: number, entry: PropertyDescriptor } | null} */
function shapeOf(value, keys) {
  let at = -1;
  for (let i = 0; i < keys.length; i++) if (keys[i] === 'length') at = i;
  if (at < 0) return null;
  const read = entryOf(value, 'length');
  if (read === null || !isData(read.entry)) return null;
  const entry = /** @type {PropertyDescriptor} */ (read.entry), length = entry.value;
  if (!apply(isInteger, undefined, [length]) || length < 0 || length > 0xffffffff) return null;
  if (keys.length !== length + 1) return null;
  for (let i = 0; i < keys.length; i++) {
    if (i === at) continue;
    const index = indexOf(keys[i]);
    if (index < 0 || index >= length) return null;
  }
  return { at, entry };
}

/** A per-call reader. `copy` copies a caller's value as own data, charging this call's STEPS; `keys` lists the own
 * string keys a copied record's source had, data or not (an accessor is named yet not copied). */
export function reader() {
  /** @type {WeakMap<object, unknown>} */ const copies = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, boolean>} */ const open = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, number>} */ const heights = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, string[]>} */ const names = construct(SavedWeakMap, []);
  let steps = 0, height = 0;
  /** @param {number} count */
  function charge(count) {
    steps += count;
    if (steps > STEPS) throw construct(SavedRangeError, [`binding picker: the state is over ${STEPS} reads`]);
  }
  /** @param {number} depth */
  function tooDeep(depth) {
    if (depth > DEPTH) throw construct(SavedRangeError, [`binding picker: the state nests over ${DEPTH} deep`]);
  }
  /** @param {object} value @param {unknown} to */
  function keep(value, to) {
    apply(weakSet, copies, [value, to]);
    return to;
  }
  /** @param {unknown} value @param {number} depth @returns {unknown} */
  function copy(value, depth) {
    charge(1);
    // Every value counts toward the depth, a primitive leaf as much as a record.
    tooDeep(depth);
    height = 0;
    if (typeof value === 'undefined' || typeof value === 'function') return undefined;
    if (value === null || typeof value !== 'object') return value;
    if (apply(weakGet, open, [value]) === true) return undefined;
    if (apply(weakHas, copies, [value])) {
      // A copy met again is reused only when its deepest value still fits under DEPTH from here.
      const tall = apply(weakGet, heights, [value]) ?? 0;
      tooDeep(depth + tall);
      height = tall;
      return apply(weakGet, copies, [value]);
    }
    const listed = isList(value), keys = keysOf(value);
    if (keys === null) return keep(value, undefined);
    charge(keys.length);
    // A list's shape is settled from its keys and own `length` alone, before any item is described.
    const shape = listed ? shapeOf(value, keys) : null;
    if (listed && shape === null) return keep(value, undefined);
    /** @type {(PropertyDescriptor | undefined)[]} */ const entries = [];
    for (let i = 0; i < keys.length; i++) {
      if (shape !== null && i === shape.at) {
        put(entries, i, shape.entry);
        continue;
      }
      const read = entryOf(value, keys[i]);
      if (read === null) return keep(value, undefined);
      put(entries, i, read.entry);
    }
    const items = listed ? itemsOf(keys, entries) : null;
    if (listed && items === null) return keep(value, undefined);
    /** @type {unknown[] | Record<string, unknown>} */ const to = listed ? [] : create(null);
    /** @type {string[]} */ const own = [];
    keep(value, to);
    apply(weakSet, open, [value, true]);
    let tallest = -1;
    if (items !== null) {
      for (let i = 0; i < items.length; i++) {
        put(to, i, copy(items[i], depth + 1));
        if (height > tallest) tallest = height;
      }
    } else {
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i], entry = entries[i];
        if (typeof key !== 'string') continue;
        put(own, own.length, key);
        if (!isData(entry)) continue;
        if (/** @type {PropertyDescriptor} */ (entry).enumerable !== true) continue;
        const from = /** @type {PropertyDescriptor} */ (entry).value, item = copy(from, depth + 1);
        // A value the copy cannot hold (a function, a cut cycle, an unreadable object) leaves its key out.
        if (item !== undefined || from === undefined) put(to, key, item);
        if (height > tallest) tallest = height;
      }
      apply(weakSet, names, [to, own]);
    }
    apply(weakSet, open, [value, false]);
    apply(weakSet, heights, [value, tallest + 1]);
    height = tallest + 1;
    return to;
  }
  return {
    /** @param {unknown} value */
    copy: (value) => copy(value, 0),
    /** @param {unknown} copied @returns {string[]} */
    keys: (copied) => copied !== null && typeof copied === 'object' ? apply(weakGet, names, [copied]) ?? [] : [],
  };
}

/** Our own result, rebuilt with ordinary prototypes: a null-prototype record of the call's copy becomes a plain object
 * and a list a plain array, own keys (symbols too, so a binding inverse keeps its payload) in order, aliases kept. It
 * reads only what this module or the ops made from the copy, never the caller's objects.
 * @template T @param {T} value @returns {T} */
export function ordinary(value) {
  /** @type {WeakMap<object, unknown>} */ const made = construct(SavedWeakMap, []);
  /** @param {unknown} from @returns {unknown} */
  function rebuild(from) {
    if (from === null || typeof from !== 'object') return from;
    if (apply(weakHas, made, [from])) return apply(weakGet, made, [from]);
    const listed = isList(from), keys = apply(ownKeys, undefined, [from]);
    /** @type {object} */ const to = listed ? [] : {};
    apply(weakSet, made, [from, to]);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], entry = apply(describe, undefined, [from, key]);
      if (listed && key === 'length') continue;
      if (isData(entry)) put(to, key, rebuild(/** @type {PropertyDescriptor} */ (entry).value));
    }
    return to;
  }
  return /** @type {T} */ (rebuild(value));
}
