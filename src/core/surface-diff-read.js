// What surface-diff.js reads from a caller, as own data, with every built-in taken at load. One reader serves a whole
// call, both stages and every surface: it reads an object's kind, its own keys and each key's descriptor once, into
// one WeakMap, so an object met twice (an alias, a shared subtree, a snapshot named by both stages) is read once.
// Records copy onto a null prototype in sorted key order, as copyData did; lists copy item by index. Every visit and
// every own key is charged to this call's budget, a shared subtree at its whole size each time it is met, and depth
// is checked through aliases. A trap's throw is never touched: the snapshot is unreadable data, never a throw.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number, SavedString = String;
const SavedWeakMap = WeakMap;
export const SavedJSON = JSON;
export const apply = SavedReflect.apply;
const construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, create = SavedObject.create, hasOwn = SavedObject.hasOwn;
const isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger, isFinite = SavedNumber.isFinite;
const sort = SavedArray.prototype.sort, trimText = SavedString.prototype.trim;
export const stringify = SavedJSON.stringify, ownKeysOf = ownKeys;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const OBJECT = SavedObject.prototype, ARRAY = SavedArray.prototype;

/** How many values and own keys one call may read from its caller. */
export const STEPS = 250000;
/** How deep a value may sit in a snapshot. */
export const DEPTH = 512;
const MAX_LENGTH = 0xffffffff, FRESH = 0, OPEN = 1, DONE = 2;
const ACYCLIC = 'expected acyclic JSON data', UNREAD = 'Expected JSON data that can be read.';

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}
/** @template T @param {T[]} list @param {T} value */
export const push = (list, value) => put(list, list.length, value);
/** @param {object} record @param {PropertyKey} key */
export const has = (record, key) => apply(hasOwn, undefined, [record, key]);
/** @param {object} record @param {string} key @returns {unknown} */
export const own = (record, key) => has(record, key) ? /** @type {Record<string, unknown>} */ (record)[key] : undefined;
/** Array.isArray on a copy of ours. @param {unknown} value @returns {value is unknown[]} */
export const isList = (value) => apply(isArray, undefined, [value]);
/** @param {string} text */
export const trim = (text) => apply(trimText, text, []);
/** Our own list sorted by code unit, as the default sort orders strings. @param {string[]} list */
export const sorted = (list) => apply(sort, list, [(/** @type {string} */ a, /** @type {string} */ b) =>
  a < b ? -1 : a > b ? 1 : 0]);

/** @typedef {{ known: boolean, list: boolean, plain: boolean, unread: boolean, keys: PropertyKey[] | null | undefined,
 *   entries: Record<string, PropertyDescriptor | null | undefined>, state: number, copy: unknown, weight: number,
 *   height: number }} Seen */
/** @typedef {{ __proto__?: null, ok: boolean, value?: unknown, path?: string, message?: string }} Copied */

/** A per-call reader: `entry` reads a stage's surface, `copy` copies a snapshot as plain JSON data. */
export function reader() {
  /** @type {WeakMap<object, Seen>} */ const seen = construct(SavedWeakMap, []);
  // This call's budget and its stop: only this call's stop ends a copy.
  const budget = { __proto__: null, steps: 0, stop: { __proto__: null, path: '', message: '' } };
  let height = 0;

  /** @param {string} path @param {string} message @returns {never} */
  function halt(path, message) {
    budget.stop.path = path;
    budget.stop.message = message;
    throw budget.stop;
  }
  /** @param {number} count @param {string} path */
  function charge(count, path) {
    budget.steps += count;
    if (budget.steps > STEPS) halt(path, `the data is over ${STEPS} reads`);
  }
  /** Halts when a value sits, or an alias reaches, past DEPTH. @param {number} depth @param {string} path
   * @param {number} [tall] */
  function deep(depth, path, tall = 1) {
    if (depth + tall - 1 > DEPTH) halt(path, `the data nests over ${DEPTH} deep`);
  }
  /** The object's record, made on first meeting with nothing read yet. @param {object} value */
  function recordOf(value) {
    let read = /** @type {Seen | undefined} */ (apply(weakGet, seen, [value]));
    if (read !== undefined) return read;
    read = /** @type {Seen} */ ({ __proto__: null, known: false, list: false, plain: false, unread: false,
      keys: undefined, entries: create(null), state: FRESH, copy: undefined, weight: 0, height: 0 });
    apply(weakSet, seen, [value, read]);
    return read;
  }
  /** Its kind, read once and only when copied: Array.isArray, then its prototype. @param {Seen} read
   * @param {object} value */
  function kindOf(read, value) {
    if (read.known) return read;
    read.known = true;
    try {
      read.list = apply(isArray, undefined, [value]);
      const proto = apply(protoOf, undefined, [value]);
      read.plain = read.list ? proto === ARRAY : proto === null || proto === OBJECT;
    } catch {
      read.unread = true;
    }
    return read;
  }
  /** One descriptor read per key: undefined when absent, null when a trap throws.
   * @param {Seen} read @param {object} value @param {string} key */
  function entryOf(read, value, key) {
    if (has(read.entries, key)) return read.entries[key];
    /** @type {PropertyDescriptor | null | undefined} */ let entry = null;
    try {
      entry = apply(describe, undefined, [value, key]);
    } catch {
      entry = null;
    }
    put(read.entries, key, entry);
    return entry;
  }
  /** An item's value when it is an enumerable data property, else a halt at its holder's path.
   * @param {PropertyDescriptor | null | undefined} entry @param {string} path */
  function dataOf(entry, path) {
    if (entry === null) return halt('snapshot', UNREAD);
    if (entry === undefined || entry.enumerable !== true || !has(entry, 'value')) {
      return halt(path, 'expected enumerable data properties');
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
    // A function, a callable proxy or another non-object is refused before a trap can run.
    if (typeof value !== 'object') return halt(path, ACYCLIC);
    const read = kindOf(recordOf(value), value);
    if (read.unread) return halt('snapshot', UNREAD);
    if (!read.plain || read.state === OPEN) return halt(path, ACYCLIC);
    if (read.state === DONE) {
      charge(read.weight - 1, path);
      deep(depth, path, read.height);
      height = read.height;
      return read.copy;
    }
    if (read.keys === undefined) {
      try {
        read.keys = apply(ownKeys, undefined, [value]);
      } catch {
        read.keys = null;
      }
    }
    if (read.keys === null) return halt('snapshot', UNREAD);
    const keys = read.keys, before = budget.steps - 1;
    charge(keys.length, path);
    for (let i = 0; i < keys.length; i++) if (typeof keys[i] !== 'string') halt(path, 'expected string keys');
    read.state = OPEN;
    try {
      read.copy = read.list ? listOf(read, value, /** @type {string[]} */ (keys), path, depth)
        : itemsOf(read, value, /** @type {string[]} */ (keys), path, depth);
      read.weight = budget.steps - before;
      read.height = height;
      read.state = DONE;
    } finally {
      if (read.state === OPEN) read.state = FRESH;
    }
    return read.copy;
  }
  /** Every key is `length` or an index below it, and `length` is checked, before an item is described.
   * @param {Seen} read @param {object} value @param {string[]} keys @param {string} path @param {number} depth */
  function listOf(read, value, keys, path, depth) {
    let named = false;
    for (let i = 0; i < keys.length; i++) if (keys[i] === 'length') named = true;
    const entry = named ? entryOf(read, value, 'length') : undefined;
    if (entry === null) return halt('snapshot', UNREAD);
    const length = entry && has(entry, 'value') ? entry.value : -1;
    if (!apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH || keys.length !== length + 1) {
      return halt(path, 'expected a dense list');
    }
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], index = +key;
      if (key !== 'length' && !(apply(isInteger, undefined, [index]) && index >= 0 && index < length
        && `${index}` === key)) return halt(path, 'expected a dense list');
    }
    /** @type {unknown[]} */ const to = [];
    let tallest = 0;
    for (let index = 0; index < length; index++) {
      const item = dataOf(entryOf(read, value, `${index}`), path);
      put(to, index, visit(item, `${path}.${index}`, depth + 1));
      if (height > tallest) tallest = height;
    }
    height = tallest + 1;
    return to;
  }
  /** @param {Seen} read @param {object} value @param {string[]} keys @param {string} path @param {number} depth */
  function itemsOf(read, value, keys, path, depth) {
    /** @type {string[]} */ const names = [];
    for (let i = 0; i < keys.length; i++) push(names, keys[i]);
    sorted(names);
    /** @type {Record<string, unknown>} */ const to = create(null);
    let tallest = 0;
    for (let i = 0; i < names.length; i++) {
      const item = dataOf(entryOf(read, value, names[i]), path);
      put(to, names[i], visit(item, `${path}.${names[i]}`, depth + 1));
      if (height > tallest) tallest = height;
    }
    height = tallest + 1;
    return to;
  }
  return {
    /** A stage's own data value at `key`, or undefined: no value, an accessor, a trap that throws, or a stage that is
     * no object (a callable is refused before a trap runs). Charged, and the copy that follows halts if over.
     * @param {unknown} stage @param {string} key */
    entry(stage, key) {
      budget.steps += 1;
      if (stage === null || typeof stage !== 'object') return undefined;
      const entry = entryOf(recordOf(stage), stage, key);
      return entry && has(entry, 'value') ? entry.value : undefined;
    },
    /** A copy of `value` as plain JSON data, or the first refusal and its path. @param {unknown} value
     * @returns {Copied} */
    copy(value) {
      try {
        return { __proto__: null, ok: true, value: visit(value, 'snapshot', 1) };
      } catch (error) {
        if (error !== budget.stop) throw error;
        return { __proto__: null, ok: false, path: budget.stop.path, message: budget.stop.message };
      }
    },
  };
}
