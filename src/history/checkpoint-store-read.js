// The own-data reader checkpoint-store.js copies a store or a snapshot through: one per public call. It keeps the
// JSON data contract of copyData (src/model/intent.js) and its refusals, and adds a budget and a memo. Every value
// met spends a step of STEPS and sits at most DEPTH deep; past either, the call stops with a token private to it and
// refuses with a TypeError. What an object gave, a copy or a refusal, is kept in a WeakMap and asked before each live
// check, so a value met again runs no trap: a copy met again is charged its whole size and height, so a shared
// value cannot make the copied tree larger or deeper than the budget allows. Keys are charged when listed, before
// one is described; a list's length is charged a level down before its keys are listed, on every visit. A trap's
// throw is never passed on: a fresh TypeError takes its place. The built-ins it leans on are taken at load.

const apply = Reflect.apply, describe = Reflect.getOwnPropertyDescriptor, define = Reflect.defineProperty;
const ownKeys = Reflect.ownKeys, protoOf = Reflect.getPrototypeOf, hasOwn = Object.hasOwn, create = Object.create;
const namesOf = Object.keys, isArray = Array.isArray, isSafeInteger = Number.isSafeInteger;
const isFiniteNumber = Number.isFinite;
const OBJECT = Object.prototype, ARRAY = Array.prototype, SavedTypeError = TypeError;
const SavedWeakMap = WeakMap, weakGet = WeakMap.prototype.get, weakSet = WeakMap.prototype.set;

/** Values a call may read, and how deep one may sit. */
export const STEPS = 1000000, DEPTH = 64;

const ACYCLIC = 'expected acyclic JSON data';
const VISITING = Symbol('visiting'), VISITING_LIST = Symbol('visiting list');
const FAILED = Symbol('failed'), FAILED_LIST = Symbol('failed list');

/** @typedef {{ copy: object, list: boolean, size: number, height: number }} Done */
/** @typedef {Done | symbol} State */
/** @typedef {{ copy: (value: unknown, path: string, depth?: number) => unknown, spent: () => number }} Reader */

/** @param {string} path @param {string} message @returns {never} */
function refuse(path, message) {
  throw new SavedTypeError(`${path}: ${message}`);
}

/** @returns {never} */
function unreadable() {
  throw new SavedTypeError('cannot be read as JSON data');
}

/** @param {object} target @param {PropertyKey} key @param {unknown} value */
function put(target, key, value) {
  define(target, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, enumerable: true,
    writable: true, configurable: true }));
}

/** The first `count` keys sorted by code unit, as Array.prototype.sort does: a stable merge. Every indexed read is
 * checked against its bound first. @param {PropertyKey[]} keys @param {number} count @returns {string[]} */
function sorted(keys, count) {
  /** @type {string[]} */ let from = [];
  for (let i = 0; i < count; i++) put(from, i, keys[i]);
  for (let w = 1; w < count; w *= 2) {
    /** @type {string[]} */ const to = [];
    for (let s = 0; s < count; s += 2 * w) {
      const mid = s + w < count ? s + w : count, end = s + 2 * w < count ? s + 2 * w : count;
      for (let i = s, j = mid, k = s; k < end; k++) {
        put(to, k, i < mid && (j >= end || from[i] <= from[j]) ? from[i++] : from[j++]);
      }
    }
    from = to;
  }
  return from;
}

/** A reader for one call, with its own stop token, step count and memo. @returns {Reader} */
export function newReader() {
  const stop = create(null), memo = new SavedWeakMap();
  let steps = 0, deepest = 0;
  /** Spends `count` steps at `depth`, before the read they pay for. @param {number} count @param {number} depth */
  const spend = (count, depth) => {
    steps += count;
    if (depth > deepest) deepest = depth;
    if (steps > STEPS || depth > DEPTH) throw stop;
  };

  /** @param {object} value @returns {PropertyKey[]} */
  function keysOf(value) {
    try {
      return ownKeys(value);
    } catch {
      return unreadable();
    }
  }

  /** The copied value at an own enumerable data `key`, charged a level down before it is described.
   * @param {object} value @param {string} key @param {string} path @param {number} depth */
  function slot(value, key, path, depth) {
    spend(1, depth + 1);
    /** @type {PropertyDescriptor | undefined} */ let entry;
    try {
      entry = describe(value, key);
    } catch {
      unreadable();
    }
    if (entry === undefined || !entry.enumerable || !hasOwn(entry, 'value')) {
      refuse(path, 'expected enumerable data properties');
    }
    return copyValue(entry.value, `${path}.${key}`, depth + 1);
  }

  /** @param {PropertyKey[]} keys @param {number} count @param {string} path @returns {asserts keys is string[]} */
  function stringKeys(keys, count, path) {
    for (let i = 0; i < count; i++) if (typeof keys[i] !== 'string') refuse(path, 'expected string keys');
  }

  /** @param {object} value @param {string} path @param {number} depth @returns {object} */
  function readList(value, path, depth) {
    let proto = null;
    try {
      proto = protoOf(value);
    } catch {
      unreadable();
    }
    if (proto !== ARRAY) refuse(path, ACYCLIC);
    const keys = keysOf(value), count = keys.length;
    spend(count, depth);
    stringKeys(keys, count, path);
    /** @type {PropertyDescriptor | undefined} */ let entry;
    try {
      entry = describe(value, 'length');
    } catch {
      unreadable();
    }
    const length = entry !== undefined && hasOwn(entry, 'value') ? entry.value : undefined;
    if (!isSafeInteger(length) || count !== length + 1) refuse(path, 'expected a dense list');
    // ownKeys guarantees unique keys and includes the non-configurable length. With this count, checking
    // each remaining name proves full coverage in any order, before even the first index is described.
    for (let i = 0; i < count; i++) {
      const key = keys[i];
      if (key === 'length') continue;
      const index = key.length <= 10 ? +key : -1;
      if (!isSafeInteger(index) || index < 0 || index >= length || `${index}` !== key) {
        refuse(path, 'expected a dense list');
      }
    }
    /** @type {unknown[]} */ const copy = [];
    for (let i = 0; i < length; i++) put(copy, i, slot(value, `${i}`, path, depth));
    return copy;
  }

  /** @param {object} value @param {string} path @param {number} depth @returns {object} */
  function readRecord(value, path, depth) {
    let proto = null;
    try {
      proto = protoOf(value);
    } catch {
      unreadable();
    }
    if (proto !== OBJECT && proto !== null) refuse(path, ACYCLIC);
    const keys = keysOf(value), count = keys.length;
    spend(count, depth);
    stringKeys(keys, count, path);
    const names = sorted(keys, count);
    /** @type {Record<string, unknown>} */ const copy = {};
    for (let i = 0; i < count; i++) put(copy, names[i], slot(value, names[i], path, depth));
    return copy;
  }

  /** A value met again costs what it cost when first read, and no trap runs. A copy's size already holds its
   * length; a list still being read, or refused, is charged its length here, once.
   * @param {State} known @param {string} path @param {number} depth */
  function revisit(known, path, depth) {
    if (typeof known === 'symbol') {
      if (known === VISITING_LIST || known === FAILED_LIST) spend(1, depth + 1);
      return refuse(path, ACYCLIC);
    }
    spend(known.size, depth + known.height);
    return known.copy;
  }

  /** @param {unknown} value @param {string} path @param {number} depth @returns {unknown} */
  function copyValue(value, path, depth) {
    spend(1, depth);
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number' && isFiniteNumber(value)) return value === 0 ? 0 : value;
    if (typeof value === 'function') {
      try {
        isArray(value);
      } catch {
        unreadable();
      }
    }
    if (typeof value !== 'object') return refuse(path, ACYCLIC);
    const known = apply(weakGet, memo, [value]);
    if (known !== undefined) return revisit(known, path, depth);
    /** @type {State} */ let state = FAILED;
    apply(weakSet, memo, [value, VISITING]);
    const start = steps, outer = deepest;
    deepest = depth;
    try {
      let list = false;
      try {
        list = isArray(value);
      } catch {
        unreadable();
      }
      if (list) {
        state = FAILED_LIST;
        apply(weakSet, memo, [value, VISITING_LIST]);
        // Its length is charged a level down before its prototype or keys are asked, as on a visit met again.
        spend(1, depth + 1);
      }
      const copy = list ? readList(value, path, depth) : readRecord(value, path, depth);
      state = /** @type {Done} */ ({ __proto__: null, copy, list, size: steps - start, height: deepest - depth });
      return copy;
    } finally {
      apply(weakSet, memo, [value, state]);
      if (outer > deepest) deepest = outer;
    }
  }

  /** A detached copy of `value`, or a TypeError naming `path`. `depth` is how deep `value` will sit in what holds
   * it, so a value saved fits when read back inside that holder. @param {unknown} value @param {string} path
   * @param {number} [depth] */
  function copy(value, path, depth = 0) {
    try {
      return copyValue(value, path, depth);
    } catch (error) {
      if (error === stop) refuse(path, `expected JSON data within ${STEPS} values and ${DEPTH} levels`);
      throw error;
    }
  }

  return /** @type {Reader} */ ({ __proto__: null, copy, spent: () => steps });
}

const costs = new SavedWeakMap();

/** What a fresh reader spends reading `value` back from its JSON: one step a value, one a key, one a slot and one
 * a list's length, a value met twice charged twice, as newReader charges. Only for frozen copies of our own, whose
 * cost cannot change, so each object's cost is kept. @param {unknown} value @returns {number} */
export function costOf(value) {
  if (value === null || typeof value !== 'object') return 1;
  const known = apply(weakGet, costs, [value]);
  if (known !== undefined) return known;
  const list = isArray(value), record = /** @type {Record<string, unknown>} */ (value);
  const keys = namesOf(record), count = keys.length;
  let cost = list ? 3 + count : 1 + count;
  for (let i = 0; i < count; i++) cost += 1 + costOf(record[keys[i]]);
  apply(weakSet, costs, [value, cost]);
  return cost;
}
