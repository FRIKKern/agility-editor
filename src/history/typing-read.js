// The own-data reader typing-batch.js reads options, a stack's methods, edits and apply results through: one per
// public call. Each (object, key) is described at most once; a record's keys are listed once and all charged before
// any is described; what a record gave, a copy or a refusal, is kept in a WeakMap and asked before any live check, so
// a value met again costs one step and no trap. Every read, memo hits included, spends a step of STEPS and sits at
// most DEPTH deep; past either, the call stops with a token private to it, which no trap can throw. A function is
// refused before any key or trap of it is read, an accessor is unreadable unrun, and a trap's throw is unreadable,
// never passed on. The built-ins it leans on are taken at load.

const apply = Reflect.apply, describe = Reflect.getOwnPropertyDescriptor, define = Reflect.defineProperty;
const ownKeys = Reflect.ownKeys, protoOf = Reflect.getPrototypeOf, hasOwn = Object.hasOwn;
const create = Object.create, isArray = Array.isArray, OBJECT = Object.prototype;
const SavedWeakMap = WeakMap, weakGet = WeakMap.prototype.get, weakSet = WeakMap.prototype.set;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;

/** Reads a call may spend, and how deep a value it reads may sit: options 0, their stack 1, its methods 2. */
export const STEPS = 100000, DEPTH = 2;

/** Read for an absent key, and for an accessor or a throwing trap. Kept in this module, so no value a caller hands
 * in can be taken for either. */
const ABSENT = Symbol('absent'), UNREADABLE = Symbol('unreadable');
const VISITING = Symbol('visiting'), FAILED = Symbol('failed');

/** @typedef {Record<PropertyKey, unknown>} Copy */
/** @typedef {{ ok: boolean, value: unknown }} Read */
/** @typedef {{ record: (value: unknown, depth: number) => Copy | null,
 *   own: (value: unknown, key: string, depth: number) => Read }} Reader */

/** @param {unknown} value @returns {PropertyDescriptor} */
const data = (value) => /** @type {PropertyDescriptor} */ (
  { __proto__: null, value, writable: true, enumerable: true, configurable: true });

/** A reader for one call. @param {object} stop the call's private token @returns {Reader} */
function reader(stop) {
  const described = new SavedWeakMap(), records = new SavedWeakMap(), lists = new SavedWeakMap();
  let steps = 0;
  /** Spends `count` steps at `depth`, before the read they pay for. @param {number} count @param {number} depth */
  const spend = (count, depth) => {
    steps += count;
    if (steps > STEPS || depth > DEPTH) throw stop;
  };

  /** The own data at `key`, asked of the memo first: ABSENT when missing, UNREADABLE for an accessor or a throwing
   * trap. @param {object} value @param {PropertyKey} key */
  function look(value, key) {
    let keys = apply(weakGet, described, [value]);
    if (keys === undefined) apply(weakSet, described, [value, (keys = new SavedMap())]);
    if (apply(mapHas, keys, [key])) return apply(mapGet, keys, [key]);
    /** @type {unknown} */ let out = UNREADABLE;
    try {
      const entry = describe(value, key);
      out = entry === undefined ? ABSENT : hasOwn(entry, 'value') ? entry.value : UNREADABLE;
    } catch {
      out = UNREADABLE;
    }
    apply(mapSet, keys, [key, out]);
    return out;
  }

  /** `look`, after a step at `depth`. @param {object} value @param {PropertyKey} key @param {number} depth */
  function field(value, key, depth) {
    spend(1, depth);
    return look(value, key);
  }

  /** A plain record's own data, every key of it, or FAILED. Checked as main checks it: the prototype first, then
   * whether it is a list, both before its keys are listed, so a refused value has no key listed.
   * @param {object} value @param {number} depth @returns {Copy | symbol} */
  function readRecord(value, depth) {
    try {
      const proto = protoOf(value);
      if ((proto !== OBJECT && proto !== null) || isArray(value)) return FAILED;
    } catch {
      return FAILED;
    }
    spend(1, depth);
    /** @type {PropertyKey[]} */ let keys;
    try {
      keys = ownKeys(value);
    } catch {
      return FAILED;
    }
    const count = keys.length;
    spend(count, depth + 1);
    /** @type {Copy} */ const copy = create(null);
    for (let at = 0; at < count; at++) {
      const key = keys[at], got = field(value, key, depth + 1);
      if (got === ABSENT || got === UNREADABLE) return FAILED;
      define(copy, key, data(got));
    }
    return copy;
  }

  /** @param {unknown} value @param {number} depth @returns {Copy | null} */
  function record(value, depth) {
    spend(1, depth);
    if (value === null || typeof value !== 'object') return null;
    const known = apply(weakGet, records, [value]);
    if (known !== undefined) return typeof known === 'symbol' ? null : known;
    apply(weakSet, records, [value, VISITING]);
    /** @type {Copy | symbol} */ let out = FAILED;
    try {
      out = readRecord(value, depth);
    } finally {
      apply(weakSet, records, [value, out]);
    }
    return typeof out === 'symbol' ? null : out;
  }

  /** The own data at `key` as a record with no prototype: ok is false for an accessor, a throwing trap, a list or a
   * value that is no object (a function among them, refused before any trap); a missing key reads as undefined. The
   * key sits a level below `value` and costs one step, a memo hit too; a list is refused, and kept refused, before
   * any key of it is listed or described.
   * @param {unknown} value @param {string} key @param {number} depth @returns {Read} */
  function own(value, key, depth) {
    spend(1, depth + 1);
    /** @type {unknown} */ let got = UNREADABLE;
    if (value !== null && typeof value === 'object') {
      const keys = apply(weakGet, described, [value]);
      if (keys !== undefined && apply(mapHas, keys, [key])) got = apply(mapGet, keys, [key]);
      else if (apply(weakGet, lists, [value]) === undefined) {
        let list = true;
        try {
          list = isArray(value);
        } catch {
          list = true;
        }
        if (list) apply(weakSet, lists, [value, FAILED]);
        else got = look(value, key);
      }
    }
    const ok = got !== UNREADABLE;
    return /** @type {Read} */ ({ __proto__: null, ok, value: ok && got !== ABSENT ? got : undefined });
  }

  return /** @type {Reader} */ ({ __proto__: null, record, own });
}

/** Runs `work` with a fresh reader; a call that runs past STEPS or DEPTH reads as `spent`.
 * @template T, U @param {(read: Reader) => T} work @param {U} spent @returns {T | U} */
export function withReader(work, spent) {
  const stop = create(null);
  try {
    return work(reader(stop));
  } catch (error) {
    if (error === stop) return spent;
    throw error;
  }
}
