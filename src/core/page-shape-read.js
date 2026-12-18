// What page-shape.js reads from a caller's page, as own data, with every built-in taken at load. One call reads each
// object once into one WeakMap: its list test, its prototype, its own keys and, when first needed, each key's
// descriptor, in copyData's order, so a later key's trap never runs before an earlier key is judged. An object met
// twice (an alias, a shared branch) is walked again from those reads, never read again, and each place gets its own
// copy, so the page handed back shares nothing with itself. Every value met and every own key listed counts one step
// against STEPS, memo hits too, and a copy nests at most DEPTH deep: past either, the call says so as a finding.
// What is JSON data is what model/intent.js copyData takes, with its messages, its paths and its key order.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap, SavedString = String;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, hasOwn = SavedObject.hasOwn, create = SavedObject.create;
const isArray = SavedArray.isArray, isSafeInteger = SavedNumber.isSafeInteger, isFinite = SavedNumber.isFinite;
const OBJECT = SavedObject.prototype, ARRAY = SavedArray.prototype;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set, slice = SavedString.prototype.slice;

/** How many values and own keys one call may read from its caller's page. */
export const STEPS = 1000000;
/** How deep a page may nest. */
export const DEPTH = 512;

/** @typedef {{ code: string, path: string, message: string }} Finding */
/** @typedef {{ list: boolean, plain: boolean, keys: PropertyKey[] | null, names: string[] | null, length: number,
 *   listed: Record<string, true> | null, entries: Record<string, PropertyDescriptor | undefined> | null }} Reads */

/** @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** Each key as copyData orders it: by code unit, a stable merge. @param {string[]} list @returns {string[]} */
function sorted(list) {
  const n = list.length;
  let from = list;
  for (let w = 1; w < n; w *= 2) {
    /** @type {string[]} */ const to = [];
    for (let s = 0; s < n; s += 2 * w) {
      const mid = s + w < n ? s + w : n, end = s + 2 * w < n ? s + 2 * w : n;
      for (let i = s, j = mid, k = s; k < end; k++) put(to, k, i < mid && (j >= end || from[i] <= from[j])
        ? from[i++] : from[j++]);
    }
    from = to;
  }
  return from;
}

/** An array index as String writes it, else -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isSafeInteger, undefined, [index]) && index >= 0 && apply(SavedString, undefined, [index]) === key
    ? index : -1;
}

/** @param {PropertyDescriptor | undefined} entry */
const isData = (entry) => entry !== undefined && entry.enumerable === true
  && apply(hasOwn, undefined, [entry, 'value']);

/**
 * `page` copied as plain JSON data with no finding, or no value and the one finding that says where it is not. A
 * getter never runs, a trap of the caller's runs at most once per object and key, and what a trap throws is never
 * touched: the object is one `data` finding at the top, as copyData's fresh TypeError made it.
 * @param {unknown} page @returns {{ value: unknown, finding: Finding | null }}
 */
export function readPage(page) {
  /** @type {WeakMap<object, Reads>} */ const memo = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, boolean>} */ const open = construct(SavedWeakMap, []);
  // This call's own stop: thrown past nothing but this call's walk, known by identity.
  const stop = { __proto__: null, finding: /** @type {Finding | null} */ (null) };
  let steps = 0;
  /** @param {string} path @param {string} message @returns {never} */
  function refuse(path, message) {
    // Paths are built as copyData builds them, `.` before every key, and lose their first `.` here, as there.
    const at = path[0] === '.' ? apply(slice, path, [1]) : path;
    stop.finding = { code: 'data', path: at, message: `${message}: a page is JSON data` };
    throw stop;
  }
  /** @param {number} count */
  function charge(count) {
    steps += count;
    if (steps > STEPS) refuse('', `the page is over ${STEPS} reads`);
  }
  /** @template T @param {() => T} get @returns {T} */
  function trap(get) {
    try {
      return get();
    } catch {
      stop.finding = { code: 'data', path: '', message: 'a page is JSON data' };
      throw stop;
    }
  }
  /** @param {object} value @returns {Reads} */
  function readsOf(value) {
    const list = trap(() => apply(isArray, undefined, [value]));
    const proto = trap(() => apply(protoOf, undefined, [value]));
    const plain = list ? proto === ARRAY : proto === OBJECT || proto === null;
    const reads = /** @type {Reads} */ ({ __proto__: null, list, plain, keys: null, names: null, length: 0,
      listed: null, entries: null });
    apply(weakSet, memo, [value, reads]);
    if (!plain) return reads;
    const keys = trap(() => apply(ownKeys, undefined, [value]));
    reads.keys = keys;
    charge(keys.length);
    /** @type {string[]} */ const names = [];
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') return reads;
      if (!list) put(names, i, key);
    }
    /** @type {Record<string, PropertyDescriptor | undefined>} */ const entries = create(null);
    if (list) {
      // The length is checked against the key count before any item is described; an index that is not an own key
      // is a hole, known without asking the object, and found where copyData finds it, in index order.
      const length = trap(() => apply(describe, undefined, [value, 'length']));
      const n = length === undefined ? NaN : length.value;
      if (!apply(isSafeInteger, undefined, [n]) || keys.length !== n + 1) return reads;
      /** @type {Record<string, true>} */ const listed = create(null);
      for (let i = 0; i < keys.length; i++) {
        const index = indexOf(keys[i]);
        if (index >= 0 && index < n) put(listed, keys[i], true);
      }
      reads.length = n;
      reads.listed = listed;
    } else reads.names = sorted(names);
    reads.entries = entries;
    return reads;
  }
  /** A key's descriptor, read from the object at most once, on first need. @param {object} value @param {Reads} reads
   * @param {string} key */
  function entryAt(value, reads, key) {
    const entries = /** @type {Record<string, PropertyDescriptor | undefined>} */ (reads.entries);
    if (apply(hasOwn, undefined, [entries, key])) return entries[key];
    const entry = reads.listed !== null && reads.listed[key] !== true ? undefined
      : trap(() => apply(describe, undefined, [value, key]));
    put(entries, key, entry);
    return entry;
  }
  /** @param {unknown} value @param {string} path @param {number} depth @returns {unknown} */
  function copy(value, path, depth) {
    charge(1);
    if (depth > DEPTH) refuse(path, `the page nests over ${DEPTH} deep`);
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number' && apply(isFinite, undefined, [value])) return value === 0 ? 0 : value;
    if (value === undefined || typeof value !== 'object') refuse(path, 'expected acyclic JSON data');
    // A first read charges its keys as it lists them; a memo hit charges them again here, as a fresh walk.
    const known = apply(weakGet, memo, [value]), reads = known ?? readsOf(value);
    if (known !== undefined && known.keys !== null) charge(known.keys.length);
    if (!reads.plain || apply(weakGet, open, [value]) === true) refuse(path, 'expected acyclic JSON data');
    const keys = /** @type {PropertyKey[]} */ (reads.keys);
    for (let i = 0; i < keys.length; i++) if (typeof keys[i] !== 'string') refuse(path, 'expected string keys');
    if (reads.entries === null) refuse(path, 'expected a dense list');
    const names = reads.names, count = names ? names.length : reads.length;
    apply(weakSet, open, [value, true]);
    /** @type {object} */ const to = reads.list ? [] : {};
    for (let i = 0; i < count; i++) {
      const key = names ? names[i] : `${i}`, entry = entryAt(value, reads, key);
      if (!isData(entry)) refuse(path, 'expected enumerable data properties');
      put(to, key, copy(/** @type {PropertyDescriptor} */ (entry).value, `${path}.${key}`, depth + 1));
    }
    apply(weakSet, open, [value, false]);
    return to;
  }
  try {
    return { value: copy(page, '', 0), finding: null };
  } catch (error) {
    if (error !== stop || stop.finding === null) throw error;
    return { value: undefined, finding: stop.finding };
  }
}
