// What surface-export.js reads from its caller: the section and the options, copied as JSON data the way copyData
// (../model/intent.js) copies them, by one reader per call with every built-in taken at load. Each object's kind,
// prototype and own keys are read once and each key described once, into one WeakMap memo that also keeps a failure
// and its reason, so an alias, a shared subtree or a section inside its options meets no trap twice. Every own key is
// charged, string or symbol, enumerable or not; a list's length costs a step and sits a level deeper; each sort
// comparison costs a step; and a shared subtree costs its whole size and height again each time it is met, as its
// copy is rebuilt each time. A step past STEPS or a value past DEPTH is a refusal at its path; a trap that throws is
// a fresh TypeError, never what it threw. Only this call's private stop ends a copy. Records copy onto a null
// prototype, so an optional key the caller left out is never found on Object.prototype.

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap, SavedTypeError = TypeError;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, hasOwn = SavedObject.hasOwn, isArray = SavedArray.isArray;
const create = SavedObject.create, sort = SavedArray.prototype.sort;
const isFinite = SavedNumber.isFinite, isSafeInteger = SavedNumber.isSafeInteger;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set, weakHas = SavedWeakMap.prototype.has;
const OBJECT = SavedObject.prototype, ARRAY = SavedArray.prototype;

/** How many values, own keys, lengths and comparisons one call may read or make. */
export const STEPS = 250000;
/** How deep a value, or a list's length, may sit. */
export const DEPTH = 512;

const NOT_DATA = 'expected acyclic JSON data';
const NOT_DENSE = 'expected a dense list';
const UNREADABLE = 'cannot be read as JSON data';

/** @param {object} target @param {PropertyKey} key @param {unknown} value */
function put(target, key, value) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value,
    enumerable: true, writable: true, configurable: true })]);
}

/** @typedef {{ __proto__: null, list: boolean, keys: string[], values: unknown[], weight: number, height: number }}
 * Read */
/** A value refused once, with its reason: met again, it is refused the same way without a trap.
 * @typedef {{ __proto__: null, failed: true, list: boolean, message: string, unreadable: boolean }} Failed */
/** @typedef {(path: string, message: string) => never} Invalid */

/** A fresh copy of data this reader built: ordinary lists and records with own data items only. @param {unknown} data
 * @returns {unknown} */
function clone(data) {
  if (data === null || typeof data !== 'object') return data;
  if (apply(isArray, undefined, [data])) {
    const from = /** @type {unknown[]} */ (data), to = [];
    for (let i = 0; i < from.length; i++) put(to, i, clone(from[i]));
    return to;
  }
  const from = /** @type {Record<string, unknown>} */ (data), keys = apply(ownKeys, undefined, [from]);
  /** @type {Record<string, unknown>} */ const to = create(null);
  for (let i = 0; i < keys.length; i++) put(to, keys[i], clone(from[/** @type {string} */ (keys[i])]));
  return to;
}

/** Whether `name` is a list's own key: its length, or the canonical index of an item below it.
 * @param {string} name @param {number} length */
function itemKey(name, length) {
  if (name === 'length') return true;
  const at = +name;
  return at >>> 0 === at && at < length && `${at}` === name;
}

/** One reader for one public call. `copy` throws what `invalid` throws, or a fresh TypeError.
 * @param {Invalid} invalid */
export function exportReader(invalid) {
  /** @type {WeakMap<object, Read | Failed | 'open'>} */ const memo = construct(SavedWeakMap, []);
  // This call's stop and budget, made here and never handed out: no trap's catch can meet them.
  const stop = { __proto__: null, path: '', message: '', unreadable: false };
  let steps = 0, height = 0;

  /** @param {string} path @param {string} message @param {boolean} [unreadable] @returns {never} */
  function halt(path, message, unreadable = false) {
    stop.path = path;
    stop.message = message;
    stop.unreadable = unreadable;
    throw stop;
  }
  /** @param {number} count @param {string} path */
  function charge(count, path) {
    steps += count;
    if (steps > STEPS) halt(path, `expected JSON data within ${STEPS} reads`);
  }
  /** @param {number} depth @param {string} path */
  const deep = (depth, path) => depth > DEPTH && halt(path, `expected JSON data nested at most ${DEPTH} deep`);
  /** @param {object} value @param {boolean} list @param {string} path @param {string} message @returns {never} */
  function fail(value, list, path, message, unreadable = false) {
    apply(weakSet, memo, [value, { __proto__: null, failed: true, list, message, unreadable }]);
    return halt(path, message, unreadable);
  }
  /** One live read: a throw becomes this call's unreadable refusal. @template T @param {object} value
   * @param {boolean} list @param {() => T} get @param {string} path @returns {T} */
  function live(value, list, get, path) {
    try {
      return get();
    } catch {
      return fail(value, list, path, UNREADABLE, true);
    }
  }
  /** @param {object} value @param {boolean} list @param {PropertyKey} key @param {string} path */
  function dataOf(value, list, key, path) {
    const entry = live(value, list, () => apply(describe, undefined, [value, key]), path);
    if (entry === undefined || !apply(hasOwn, undefined, [entry, 'enumerable']) || entry.enumerable !== true ||
      !apply(hasOwn, undefined, [entry, 'value'])) {
      return fail(value, list, path, list ? NOT_DENSE : 'expected enumerable data properties');
    }
    return entry.value;
  }
  /** @param {unknown} value @param {string} path @param {number} depth @returns {unknown} */
  function visit(value, path, depth) {
    charge(1, path);
    deep(depth, path);
    height = 1;
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number' && apply(isFinite, undefined, [value])) return value === 0 ? 0 : value;
    // A callable, like every other non-object, is refused before any key or trap of it is read.
    if (typeof value !== 'object' || value === null) return halt(path, NOT_DATA);
    // The memo, failures included, is asked before any live check of the value.
    const seen = apply(weakHas, memo, [value]) ? apply(weakGet, memo, [value]) : undefined;
    if (seen === 'open') return halt(path, NOT_DATA);
    if (seen !== undefined && 'failed' in seen) return halt(path, seen.message, seen.unreadable);
    if (seen !== undefined) {
      charge(seen.weight - 1, path);
      deep(depth + seen.height - 1, path);
      height = seen.height;
      return clone(build(seen));
    }
    return first(value, path, depth);
  }
  /** @param {object} value @param {string} path @param {number} depth */
  function first(value, path, depth) {
    const before = steps - 1;
    const list = live(value, false, () => apply(isArray, undefined, [value]), path);
    const proto = live(value, list, () => apply(protoOf, undefined, [value]), path);
    if (list ? proto !== ARRAY : proto !== OBJECT && proto !== null) return fail(value, list, path, NOT_DATA);
    const keys = live(value, list, () => apply(ownKeys, undefined, [value]), path);
    charge(keys.length, path);
    /** @type {string[]} */ const names = [];
    for (let i = 0; i < keys.length; i++) {
      if (typeof keys[i] !== 'string') return fail(value, list, path, 'expected string keys');
      put(names, i, keys[i]);
    }
    apply(weakSet, memo, [value, 'open']);
    /** @type {Read} */ let read;
    try {
      read = list ? listOf(value, names, path, depth) : recordOf(value, names, path, depth);
    } catch (error) {
      // A child's refusal is this value's too: it is kept as failed with the child's reason, never left open, so
      // meeting it again says what was wrong instead of calling it a cycle.
      if (error === stop) apply(weakSet, memo, [value, { __proto__: null, failed: true, list,
        message: stop.message, unreadable: stop.unreadable }]);
      throw error;
    }
    read.weight = steps - before;
    apply(weakSet, memo, [value, read]);
    return build(read);
  }
  /** @param {object} value @param {string[]} names @param {string} path @param {number} depth @returns {Read} */
  function listOf(value, names, path, depth) {
    charge(1, path);
    deep(depth + 1, path);
    const length = dataOrNone(live(value, true, () => apply(describe, undefined, [value, 'length']), path));
    if (typeof length !== 'number' || length >>> 0 !== length || !apply(isSafeInteger, undefined, [length]) ||
      names.length !== length + 1) return fail(value, true, path, NOT_DENSE);
    // Each key is checked against the length, so a proxy's keys can't promise items its descriptors then invent.
    for (let i = 0; i < names.length; i++) if (!itemKey(names[i], length)) return fail(value, true, path, NOT_DENSE);
    /** @type {unknown[]} */ const values = [];
    let tallest = 1;
    // Items are read by index, so a proxy that lists its keys in any order still copies in index order.
    for (let i = 0; i < length; i++) {
      put(values, i, visit(dataOf(value, true, `${i}`, path), `${path}.${i}`, depth + 1));
      if (height > tallest) tallest = height;
    }
    height = tallest + 1;
    return { __proto__: null, list: true, keys: [], values, weight: 0, height };
  }
  /** @param {object} value @param {string[]} names @param {string} path @param {number} depth @returns {Read} */
  function recordOf(value, names, path, depth) {
    apply(sort, names, [(/** @type {string} */ a, /** @type {string} */ b) => {
      charge(1, path);
      return a < b ? -1 : a > b ? 1 : 0;
    }]);
    /** @type {unknown[]} */ const values = [];
    let tallest = 0;
    for (let i = 0; i < names.length; i++) {
      put(values, i, visit(dataOf(value, false, names[i], path), `${path}.${names[i]}`, depth + 1));
      if (height > tallest) tallest = height;
    }
    height = tallest + 1;
    return { __proto__: null, list: false, keys: names, values, weight: 0, height };
  }
  return {
    /** A copy of `value` as JSON data: ordinary lists, and null-prototype records whose keys are in code-unit order.
     * @param {unknown} value @param {string} path @returns {unknown} */
    copy(value, path) {
      try {
        return visit(value, path, 0);
      } catch (error) {
        if (error !== stop) throw error;
        if (stop.unreadable) throw new SavedTypeError(UNREADABLE);
        return invalid(stop.path, stop.message);
      }
    },
  };
}

/** The copy a read makes: its values are already this reader's own. @param {Read} read */
function build(read) {
  if (read.list) {
    /** @type {unknown[]} */ const to = [];
    for (let i = 0; i < read.values.length; i++) put(to, i, read.values[i]);
    return to;
  }
  /** @type {Record<string, unknown>} */ const to = create(null);
  for (let i = 0; i < read.keys.length; i++) put(to, read.keys[i], read.values[i]);
  return to;
}

/** @param {PropertyDescriptor | undefined} entry */
const dataOrNone = (entry) => entry && apply(hasOwn, undefined, [entry, 'value']) ? entry.value : -1;
