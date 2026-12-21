// The own-data reader select.js reads a selection through: one per public call. Each (object, key) is described at
// most once and each list's keys listed once; what an object gave, a copy or a refusal, is kept in a WeakMap and
// asked before any live check, so a value met again costs one step and no trap. Every read, memo hits included,
// spends a step of STEPS and sits at most DEPTH deep; past either, the call stops with a token private to it, which
// no trap can throw. A function is refused before any key or trap of it is read, an accessor is unreadable unrun,
// and a trap's throw is unreadable, never passed on. The built-ins it leans on are taken at load.

const apply = Reflect.apply, describe = Reflect.getOwnPropertyDescriptor, define = Reflect.defineProperty;
const ownKeys = Reflect.ownKeys, hasOwn = Object.hasOwn, create = Object.create, isArray = Array.isArray;
const SavedWeakMap = WeakMap, weakGet = WeakMap.prototype.get, weakSet = WeakMap.prototype.set;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const charCodeAt = String.prototype.charCodeAt, SavedString = String;

/** Reads a call may spend, and how deep a value it reads may sit. */
export const STEPS = 1000000, DEPTH = 4;

/** Read when a key is an accessor or a trap throws: unreadable, never the same as a missing key. Kept in this
 * module, so no value a caller hands in can be taken for it. */
const UNREADABLE = Symbol('unreadable');
const VISITING = Symbol('visiting'), FAILED = Symbol('failed'), FAILED_LIST = Symbol('failed list');

/** @typedef {{ section: string, ids: string[] }} Selection */
/** @typedef {{ ok: boolean, value: unknown }} Read */
/** @typedef {{ own: (value: object, key: string, depth: number) => Read,
 *   selection: (value: unknown, depth: number) => Selection | null }} Reader */

/** @param {unknown} value @returns {PropertyDescriptor} */
const data = (value) => /** @type {PropertyDescriptor} */ (
  { __proto__: null, value, writable: true, enumerable: true, configurable: true });

/** Whether `key` names a canonical index below `length`: '0', or digits with no leading zero. No regex runs, and
 * at most ten characters are looked at. @param {PropertyKey} key @param {number} length */
function isIndex(key, length) {
  if (typeof key !== 'string') return false;
  const size = key.length;
  if (size === 0 || size > 10 || (size > 1 && apply(charCodeAt, key, [0]) === 48)) return false;
  let index = 0;
  for (let i = 0; i < size; i++) {
    const digit = apply(charCodeAt, key, [i]) - 48;
    if (digit < 0 || digit > 9) return false;
    index = index * 10 + digit;
  }
  return index < length;
}

/** A reader for one call. @param {object} stop the call's private token @returns {Reader} */
function reader(stop) {
  const described = new SavedWeakMap(), records = new SavedWeakMap(), lists = new SavedWeakMap();
  let steps = 0;
  /** Spends `count` steps at `depth`, before the read they pay for. @param {number} count @param {number} depth */
  const spend = (count, depth) => {
    steps += count;
    if (steps > STEPS || depth > DEPTH) throw stop;
  };

  /** The own data at `key`: undefined when absent, UNREADABLE for an accessor or a throwing trap.
   * @param {object} value @param {string} key @param {number} depth */
  function field(value, key, depth) {
    spend(1, depth);
    let keys = apply(weakGet, described, [value]);
    if (keys === undefined) apply(weakSet, described, [value, (keys = new SavedMap())]);
    if (apply(mapHas, keys, [key])) return apply(mapGet, keys, [key]);
    let out = UNREADABLE;
    try {
      const entry = describe(value, key);
      out = entry === undefined ? undefined : hasOwn(entry, 'value') ? entry.value : UNREADABLE;
    } catch {
      out = UNREADABLE;
    }
    apply(mapSet, keys, [key, out]);
    return out;
  }

  /** A dense list's own string ids, or FAILED_LIST. The length is checked as a whole uint32, and the own keys must be
   * exactly `length` and each index below it, once, in any order; all are charged before any is described.
   * @param {object} list @param {number} depth @returns {string[] | symbol} */
  function readIds(list, depth) {
    let array = false;
    try {
      array = isArray(list);
    } catch {
      return FAILED_LIST;
    }
    if (!array) return FAILED_LIST;
    const length = field(list, 'length', depth + 1);
    if (typeof length !== 'number' || length >>> 0 !== length) return FAILED_LIST;
    spend(1, depth);
    /** @type {PropertyKey[]} */ let keys;
    try {
      keys = ownKeys(list);
    } catch {
      return FAILED_LIST;
    }
    const count = keys.length;
    if (count !== length + 1) return FAILED_LIST;
    spend(count, depth);
    const found = create(null);
    for (let at = 0; at < count; at++) {
      const key = keys[at];
      if (typeof key !== 'string' || (key !== 'length' && !isIndex(key, length)) || hasOwn(found, key)) {
        return FAILED_LIST;
      }
      define(found, key, data(true));
    }
    /** @type {string[]} */ const ids = [];
    for (let index = 0; index < length; index++) {
      const id = field(list, SavedString(index), depth + 1);
      if (typeof id !== 'string') return FAILED_LIST;
      define(ids, index, data(id));
    }
    define(ids, 'length', /** @type {PropertyDescriptor} */ ({ __proto__: null, value: length, writable: true }));
    return ids;
  }

  /** @param {unknown} list @param {number} depth @returns {string[] | null} */
  function ids(list, depth) {
    spend(1, depth);
    if (list === null || typeof list !== 'object') return null;
    const known = apply(weakGet, lists, [list]);
    if (known !== undefined) {
      // A list met again still pays for its length, a level down, as a fresh one does.
      spend(1, depth + 1);
      return typeof known === 'symbol' ? null : known;
    }
    apply(weakSet, lists, [list, VISITING]);
    /** @type {string[] | symbol} */ let out = FAILED_LIST;
    try {
      out = readIds(list, depth);
    } finally {
      apply(weakSet, lists, [list, out]);
    }
    return typeof out === 'symbol' ? null : out;
  }

  /** @param {object} sel @param {number} depth @returns {Selection | symbol} */
  function readSelection(sel, depth) {
    let array = true;
    try {
      array = isArray(sel);
    } catch {
      return FAILED;
    }
    if (array) return FAILED;
    const section = field(sel, 'section', depth);
    if (typeof section !== 'string') return FAILED;
    const copy = ids(field(sel, 'ids', depth), depth + 1);
    return copy === null ? FAILED : { section, ids: copy };
  }

  /** @param {unknown} sel @param {number} depth @returns {Selection | null} */
  function selection(sel, depth) {
    spend(1, depth);
    if (sel === null || typeof sel !== 'object') return null;
    const known = apply(weakGet, records, [sel]);
    if (known !== undefined) return typeof known === 'symbol' ? null : known;
    apply(weakSet, records, [sel, VISITING]);
    /** @type {Selection | symbol} */ let out = FAILED;
    try {
      out = readSelection(sel, depth);
    } finally {
      apply(weakSet, records, [sel, out]);
    }
    return typeof out === 'symbol' ? null : out;
  }

  /** The own data at `key` as a record with no prototype: ok is false for an accessor or a throwing trap.
   * @param {object} value @param {string} key @param {number} depth @returns {Read} */
  function own(value, key, depth) {
    const got = field(value, key, depth), ok = got !== UNREADABLE;
    return /** @type {Read} */ ({ __proto__: null, ok, value: ok ? got : undefined });
  }

  return /** @type {Reader} */ ({ __proto__: null, own, selection });
}

/** Runs `work` with a fresh reader; a call that runs past STEPS or DEPTH reads as `spent`.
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
