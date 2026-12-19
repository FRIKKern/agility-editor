// What agent-proposal.js reads from its caller: the proposal, the section and the options, as own data, with every
// built-in taken at load. One call reads each object once into one WeakMap shared by all three: its list test, its
// prototype, its own keys and, when first needed, each key's descriptor, in copyData's order (model/intent.js). An
// object met twice (an alias, a shared branch, one object in both the proposal and the section) is walked again from
// those reads, never read again, and each place gets its own copy. Every value met and every own key listed counts
// one step against STEPS, memo hits too, and a copy nests at most DEPTH deep: past either, the call refuses with one
// data finding. What is JSON data is what copyData takes, with its messages and its key order.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap, SavedString = String, SavedRegExp = RegExp;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, hasOwn = SavedObject.hasOwn, create = SavedObject.create;
const isArray = SavedArray.isArray, isSafeInteger = SavedNumber.isSafeInteger, isFinite = SavedNumber.isFinite;
const OBJECT = SavedObject.prototype, ARRAY = SavedArray.prototype;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const exec = SavedRegExp.prototype.exec, trim = SavedString.prototype.trim;
const startsWith = SavedString.prototype.startsWith;
const clone = structuredClone;

/** How many values and own keys one call may read from its caller. */
export const STEPS = 1000000;
/** How deep a proposal or a section may nest. */
export const DEPTH = 512;
/** Said for a value a proxy trap makes unreadable; what the trap threw is never touched. */
export const UNREADABLE = 'expected plain JSON data the editor can apply';

/** @typedef {(path: string, message: string) => never} Invalid */
/** @typedef {{ head: boolean, list: boolean, plain: boolean, keys: PropertyKey[] | null, names: string[] | null,
 *   length: number, dense: boolean,
 *   entries: Record<string, PropertyDescriptor | undefined> }} Reads */

/** @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);

/** An own data value of a copy made here, or of a record the caller's own step returned. @param {unknown} record
 * @param {string} key */
export function own(record, key) {
  if (record === null || typeof record !== 'object') return undefined;
  const entry = apply(describe, undefined, [record, key]);
  return entry !== undefined && apply(hasOwn, undefined, [entry, 'value']) ? entry.value : undefined;
}

/** Whether `list` holds `value`, by index. @param {readonly unknown[]} list @param {unknown} value */
export function holds(list, value) {
  for (let i = 0; i < list.length; i++) if (list[i] === value) return true;
  return false;
}

/** @param {unknown} value @returns {value is unknown[]} */
export const isList = (value) => apply(isArray, undefined, [value]);
/** @param {RegExp} pattern @param {string} text */
export const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;
/** @param {unknown} value @returns {value is string} */
export const named = (value) => typeof value === 'string' && apply(trim, value, []).length > 0;
/** @param {string} text @param {string} start */
export const starts = (text, start) => apply(startsWith, text, [start]);
/** structuredClone as it was at load. @template T @param {T} value @returns {T} */
export const cloned = (value) => /** @type {T} */ (apply(clone, undefined, [value]));

/** A record of a copy made here, or of a section a step returned: an object, not a list, whose prototype is
 * Object.prototype or null. @param {unknown} value @returns {value is Record<string, unknown>} */
export function isRecord(value) {
  if (value === null || typeof value !== 'object' || isList(value)) return false;
  const proto = apply(protoOf, undefined, [value]);
  return proto === OBJECT || proto === null;
}

/** Each finding with its path under `at`. @template {{ path: string }} F @param {readonly F[]} findings
 * @param {string} at @returns {F[]} */
export function under(findings, at) {
  /** @type {F[]} */ const out = [];
  for (let i = 0; i < findings.length; i++) {
    const f = findings[i];
    append(out, { ...f, path: f.path ? `${at}.${f.path}` : at });
  }
  return out;
}

/** Where the block `id` sits in a section, or -1. @param {unknown} section @param {unknown} id */
export function blockAt(section, id) {
  const blocks = own(section, 'blocks');
  if (!isList(blocks)) return -1;
  for (let i = 0; i < blocks.length; i++) if (own(blocks[i], 'id') === id) return i;
  return -1;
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

/**
 * The reads of one call. `invalid` throws the call's own refusal, and is only ever called outside a trap's catch.
 * @param {Invalid} invalid
 */
export function reader(invalid) {
  /** @type {WeakMap<object, Reads>} */ const memo = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, boolean>} */ const open = construct(SavedWeakMap, []);
  const budget = { __proto__: null, steps: 0, root: '', loose: false };
  /** @param {number} count */
  function charge(count) {
    budget.steps += count;
    if (budget.steps > STEPS) invalid(budget.root, `over ${STEPS} reads`);
  }
  /** @template T @param {() => T} get @param {string} path @returns {T} */
  function trap(get, path) {
    let failed = false, value;
    try {
      value = get();
    } catch {
      failed = true;
    }
    if (failed) invalid(path, UNREADABLE);
    return /** @type {T} */ (value);
  }
  /** @param {object} value @returns {Reads} */
  function readsOf(value) {
    const known = apply(weakGet, memo, [value]);
    if (known !== undefined) return known;
    const reads = /** @type {Reads} */ ({ __proto__: null, head: false, list: false, plain: false, keys: null,
      names: null, length: 0, dense: false, entries: create(null) });
    apply(weakSet, memo, [value, reads]);
    return reads;
  }
  /** The list test, prototype and own keys, read once. @param {object} value @param {Reads} reads */
  function head(value, reads) {
    reads.head = true;
    const list = trap(() => apply(isArray, undefined, [value]), budget.root);
    const proto = trap(() => apply(protoOf, undefined, [value]), budget.root);
    reads.list = list;
    reads.plain = list ? proto === ARRAY : proto === OBJECT || proto === null;
    if (!reads.plain) return;
    const keys = trap(() => apply(ownKeys, undefined, [value]), budget.root);
    reads.keys = keys;
    charge(keys.length);
    /** @type {string[]} */ const names = [];
    for (let i = 0; i < keys.length; i++) {
      if (typeof keys[i] !== 'string') return;
      if (!list) put(names, i, keys[i]);
    }
    if (!list) {
      reads.names = sorted(names);
      reads.dense = true;
      return;
    }
    // The length and every key are checked before an item is described: each key is 'length' or an index under the
    // length, and there is one more key than the length, so a hole or a stray key is refused unasked.
    const length = trap(() => apply(describe, undefined, [value, 'length']), budget.root);
    const n = length === undefined ? NaN : length.value;
    if (!apply(isSafeInteger, undefined, [n]) || n < 0 || n > 0xffffffff || keys.length !== n + 1) return;
    for (let i = 0; i < keys.length; i++) {
      const index = indexOf(keys[i]);
      if (keys[i] !== 'length' && (index < 0 || index >= n)) return;
    }
    reads.length = n;
    reads.dense = true;
  }
  /** A key's descriptor, read at most once, on first need. @param {object} value @param {Reads} reads
   * @param {string} key */
  function entryAt(value, reads, key) {
    if (apply(hasOwn, undefined, [reads.entries, key])) return reads.entries[key];
    const entry = trap(() => apply(describe, undefined, [value, key]), budget.root);
    put(reads.entries, key, entry);
    return entry;
  }
  /** @param {unknown} value @param {string} path @param {number} depth @returns {unknown} */
  function copy(value, path, depth) {
    charge(1);
    if (depth > DEPTH) invalid(path, `nests over ${DEPTH} deep`);
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    // A loose read keeps a primitive as it is, as validateSection reads it: undefined in a field it ignores.
    if (budget.loose && typeof value !== 'object' && typeof value !== 'function') return value;
    if (typeof value === 'number' && apply(isFinite, undefined, [value])) return value === 0 ? 0 : value;
    if (value === undefined || typeof value !== 'object') invalid(path, 'expected acyclic JSON data');
    const reads = readsOf(value);
    // A first read charges its keys as it lists them; a memo hit charges them again here, as a fresh walk.
    if (!reads.head) head(value, reads);
    else if (reads.keys !== null) charge(reads.keys.length);
    if (!reads.plain || apply(weakGet, open, [value]) === true) invalid(path, 'expected acyclic JSON data');
    const keys = /** @type {PropertyKey[]} */ (reads.keys);
    for (let i = 0; i < keys.length; i++) if (typeof keys[i] !== 'string') invalid(path, 'expected string keys');
    if (!reads.dense) invalid(path, 'expected a dense list');
    const names = reads.names, count = names ? names.length : reads.length;
    apply(weakSet, open, [value, true]);
    /** @type {object} */ const to = reads.list ? [] : { __proto__: null };
    for (let i = 0; i < count; i++) {
      const key = names ? names[i] : `${i}`, entry = entryAt(value, reads, key);
      if (entry === undefined || entry.enumerable !== true || !apply(hasOwn, undefined, [entry, 'value']))
        invalid(path, 'expected enumerable data properties');
      put(to, key, copy(/** @type {PropertyDescriptor} */ (entry).value, `${path}.${key}`, depth + 1));
    }
    apply(weakSet, open, [value, false]);
    return to;
  }
  return {
    /** `value` copied as plain JSON data, or this call's refusal at `path`; `loose` keeps each primitive.
     * @param {unknown} value @param {string} path @param {boolean} [loose] @returns {unknown} */
    data(value, path, loose = false) {
      budget.root = path;
      budget.loose = loose;
      return copy(value, path, 0);
    },
    /** An option's own value: none when the options are not an object or the key is not their own; an accessor is
     * refused at `options`. @param {unknown} options @param {string} key */
    option(options, key) {
      budget.root = 'options';
      charge(1);
      if (options === null || (typeof options !== 'object' && typeof options !== 'function')) return undefined;
      const entry = entryAt(options, readsOf(options), key);
      if (entry === undefined) return undefined;
      if (!apply(hasOwn, undefined, [entry, 'value'])) invalid('options', 'options are own data');
      return entry.value;
    },
  };
}
