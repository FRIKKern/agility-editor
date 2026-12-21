// What portable-envelope.js reads from a caller, as own data, with every built-in taken at load. A reader lists each
// object's own keys, its prototype and whether it is a list once, and describes each key once, into a copy memoised
// in one WeakMap per call, so an object met twice (an alias, a shared subtree, a doc inside its options) is read
// once. Records copy onto a null prototype, so a planted Object.prototype member never supplies a value, and keep
// their key order. Plain JSON data alone copies: a string, a boolean, a finite number or null; a list whose own keys
// are exactly `length` and every index below it, each an enumerable data item; a record with no prototype or
// Object.prototype whose own keys are strings, each an enumerable data property. Anything else, a cycle, an object a
// trap makes unreadable, a step past STEPS or a value past DEPTH is a finding at its path. A shared subtree costs its
// whole size each time it is met, as the canonical text writes it out each time.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, create = SavedObject.create, hasOwn = SavedObject.hasOwn;
const isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger, isFinite = SavedNumber.isFinite;
const sort = SavedArray.prototype.sort;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set, weakHas = SavedWeakMap.prototype.has;
const OBJECT = SavedObject.prototype, ARRAY = SavedArray.prototype, JSON_ = JSON, stringify = JSON_.stringify;
const keysOf = SavedObject.keys;

/** How many values and own keys one call may read from its caller. */
export const STEPS = 250000;
/** How deep a value may sit. */
export const DEPTH = 512;

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** @template T @param {T[]} list @param {T} value */
export const push = (list, value) => put(list, list.length, value);

/** Array.isArray, but a revoked proxy is no list. @param {unknown} value @returns {value is unknown[]} */
export function isList(value) {
  try {
    return apply(isArray, undefined, [value]);
  } catch {
    return false;
  }
}

/** Sorts a list of our own by code unit, by the saved sort. @param {string[]} list */
export const sorted = (list) => apply(sort, list, [(/** @type {string} */ a, /** @type {string} */ b) =>
  a < b ? -1 : a > b ? 1 : 0]);

/** A canonical array index below `length`, else -1. @param {PropertyKey} key @param {number} length */
function indexIn(key, length) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < length && `${index}` === key ? index : -1;
}

/** Emit sorted members directly so integer-like keys follow the same string order as all other keys.
 * @param {unknown} data @returns {string}
 */
export function canonicalJSON(data) {
  let out = '';
  if (isList(data)) {
    for (let i = 0; i < data.length; i++) out += `${i ? ',' : ''}${canonicalJSON(data[i])}`;
    return `[${out}]`;
  }
  if (data === null || typeof data !== 'object') return apply(stringify, JSON_, [data]);
  const keys = sorted(keysOf(data));
  for (let i = 0; i < keys.length; i++) {
    out += `${i ? ',' : ''}${apply(stringify, JSON_, [keys[i]])}:${canonicalJSON(data[keys[i]])}`;
  }
  return `{${out}}`;
}

/** @typedef {{ list: boolean, plain: boolean, keys: PropertyKey[] }} Shape */
/** @typedef {{ code: string, path: string, message: string }} Finding */
/** @typedef {{ value?: unknown, finding?: Finding }} Copied */

/** A per-call reader. `shape` reads an object's kind and own keys once; `copy` copies a value as plain JSON data. */
export function reader() {
  /** @type {WeakMap<object, Shape | null>} */ const shapes = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, unknown>} */ const copies = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, number>} */ const weights = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, number>} */ const heights = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, boolean>} */ const open = construct(SavedWeakMap, []);
  // This call's budget and its stop: only this call's stop ends a copy, and no trap's catch can meet it.
  const budget = { __proto__: null, steps: 0, stop: { __proto__: null, message: '' } };
  /** @type {(string | number)[]} */ const trail = [];
  let base = '', start = 0, height = 0;

  /** @param {number} depth @param {string} message @returns {never} */
  function halt(depth, message) {
    budget.stop.message = message;
    trail.length = depth - start;
    throw budget.stop;
  }
  /** @param {number} count @param {number} depth */
  function charge(count, depth) {
    budget.steps += count;
    if (budget.steps > STEPS) halt(depth, `the data is over ${STEPS} reads`);
  }
  /** Halts at `depth` when a value sits, or an alias reaches, past DEPTH.
   * @param {number} depth @param {number} [tall] */
  const deep = (depth, tall = 1) => depth + tall - 1 > DEPTH && halt(depth, `the data nests over ${DEPTH} deep`);
  /** @param {object} value @returns {Shape | null} */
  function shape(value) {
    if (apply(weakHas, shapes, [value])) return apply(weakGet, shapes, [value]);
    /** @type {Shape | null} */ let read = null;
    try {
      const list = apply(isArray, undefined, [value]), proto = apply(protoOf, undefined, [value]);
      read = /** @type {Shape} */ ({ __proto__: null, list,
        plain: list ? proto === ARRAY : proto === null || proto === OBJECT, keys: apply(ownKeys, undefined, [value]) });
    } catch {
      read = null;
    }
    apply(weakSet, shapes, [value, read]);
    return read;
  }
  /** @param {object} value @param {PropertyKey} key @returns {PropertyDescriptor | undefined | null} */
  function entryOf(value, key) {
    try {
      return apply(describe, undefined, [value, key]);
    } catch {
      return null;
    }
  }
  /** The entry's value when it is an enumerable data property, else a halt at `depth`.
   * @param {PropertyDescriptor | undefined | null} entry @param {number} depth */
  function dataOf(entry, depth) {
    if (entry === null) return halt(depth, 'expected plain JSON data');
    if (entry === undefined || entry.enumerable !== true || !apply(hasOwn, undefined, [entry, 'value'])) {
      return halt(depth, 'expected an enumerable data property');
    }
    return entry.value;
  }
  /** @param {unknown} value @param {number} depth @returns {unknown} */
  function visit(value, depth) {
    charge(1, depth);
    deep(depth);
    height = 1;
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') return apply(isFinite, undefined, [value]) ? value : halt(depth,
      'expected plain JSON data');
    if (typeof value !== 'object') return halt(depth, 'expected plain JSON data');
    if (apply(weakGet, open, [value]) === true) return halt(depth, 'cyclic data cannot be serialized');
    if (apply(weakHas, copies, [value])) {
      const tall = apply(weakGet, heights, [value]);
      charge(apply(weakGet, weights, [value]) - 1, depth);
      deep(depth, tall);
      height = tall;
      return apply(weakGet, copies, [value]);
    }
    const before = budget.steps - 1, read = shape(value);
    if (read !== null) charge(read.keys.length, depth);
    if (read === null || !read.plain) return halt(depth, 'expected plain JSON data');
    const keys = read.keys;
    apply(weakSet, open, [value, true]);
    const to = read.list ? listOf(value, keys, depth) : recordOf(value, keys, depth);
    apply(weakSet, open, [value, false]);
    apply(weakSet, copies, [value, to]);
    apply(weakSet, weights, [value, budget.steps - before]);
    apply(weakSet, heights, [value, height]);
    return to;
  }
  /** @param {object} value @param {PropertyKey[]} keys @param {number} depth */
  function listOf(value, keys, depth) {
    const dense = () => halt(depth, 'expected string-keyed data or a dense array');
    let named = false;
    for (let i = 0; i < keys.length; i++) if (keys[i] === 'length') named = true;
    const length = named ? dataOrNone(entryOf(value, 'length')) : -1;
    if (!apply(isInteger, undefined, [length]) || length < 0 || keys.length !== length + 1) return dense();
    for (let i = 0; i < keys.length; i++) if (keys[i] !== 'length' && indexIn(keys[i], length) < 0) return dense();
    /** @type {unknown[]} */ const to = [];
    let tallest = 0;
    for (let index = 0; index < length; index++) {
      put(trail, depth - start, index);
      put(to, index, visit(dataOf(entryOf(value, `${index}`), depth + 1), depth + 1));
      if (height > tallest) tallest = height;
    }
    height = tallest + 1;
    return to;
  }
  /** @param {object} value @param {PropertyKey[]} keys @param {number} depth */
  function recordOf(value, keys, depth) {
    /** @type {string[]} */ const names = [];
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') return halt(depth, 'expected string-keyed data or a dense array');
      push(names, key);
    }
    // Visited in sorted order, so the first finding is the one the canonical text meets first.
    /** @type {string[]} */ const order = [];
    for (let i = 0; i < names.length; i++) push(order, names[i]);
    sorted(order);
    /** @type {Record<string, unknown>} */ const items = create(null);
    let tallest = 0;
    for (let i = 0; i < order.length; i++) {
      put(trail, depth - start, order[i]);
      put(items, order[i], visit(dataOf(entryOf(value, order[i]), depth + 1), depth + 1));
      if (height > tallest) tallest = height;
    }
    /** @type {Record<string, unknown>} */ const to = create(null);
    for (let i = 0; i < names.length; i++) put(to, names[i], items[names[i]]);
    height = tallest + 1;
    return to;
  }
  /** The path a halt names: `base`, then each key or index this copy stood on. */
  function pathOf() {
    let path = base;
    for (let i = 0; i < trail.length; i++) {
      const step = trail[i];
      path = typeof step === 'number' ? `${path}[${step}]` : path ? `${path}.${step}` : step;
    }
    return path;
  }
  return {
    /** @param {unknown} value */
    shape: (value) => value !== null && typeof value === 'object' ? shape(value) : null,
    /** A copy of `value` as plain JSON data, or the first finding, its path under `at`; `depth` is where it sits.
     * @param {unknown} value @param {string} at @param {number} depth @returns {Copied} */
    copy(value, at, depth) {
      base = at;
      start = depth;
      trail.length = 0;
      try {
        return /** @type {Copied} */ ({ __proto__: null, value: visit(value, depth) });
      } catch (error) {
        if (error !== budget.stop) throw error;
        const finding = { code: 'envelope-json', path: pathOf(), message: budget.stop.message };
        return /** @type {Copied} */ ({ __proto__: null, finding });
      }
    },
  };
}

/** @param {PropertyDescriptor | undefined | null} entry */
const dataOrNone = (entry) => entry && apply(hasOwn, undefined, [entry, 'value']) ? entry.value : -1;
