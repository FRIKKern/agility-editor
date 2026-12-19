// What session.js reads from its caller: the first draft and field schema, user ops and write fences, agent edits and
// merge traces. One reader serves one call and every argument of it, through one WeakMap memo: each object's
// prototype, list kind, own keys and named descriptors are read once, and an object that could not be read stays
// unreadable for the rest of the call. No getter, setter or prototype member runs. A callable (a function or a
// callable proxy) is refused before any trap fires. Every visit (primitives, nullish values and memo hits included)
// and every listed own key costs one step of the call's own budget before a descriptor is read; past MAX_VISITS steps
// or MAX_DEPTH levels the read is unreadable, never a hang or a stack overflow. Copied records have no prototype;
// copied lists are dense arrays whose every index is their own, so a planted Array.prototype index never answers.
// Every built-in is taken at load, so a page that replaces one later changes nothing.

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, ObjectCtor = GLOBAL.Object, ArrayCtor = GLOBAL.Array;
const apply = REFLECT.apply, construct = REFLECT.construct, ownKeys = REFLECT.ownKeys, freeze = ObjectCtor.freeze;
const describe = REFLECT.getOwnPropertyDescriptor, define = REFLECT.defineProperty, protoOf = REFLECT.getPrototypeOf;
const hasOwn = ObjectCtor.hasOwn, isArray = ArrayCtor.isArray, isInteger = GLOBAL.Number.isInteger;
const OBJECT_PROTO = ObjectCtor.prototype, ARRAY_PROTO = ArrayCtor.prototype;
const charCodeAt = GLOBAL.String.prototype.charCodeAt;
const SavedWeakMap = GLOBAL.WeakMap, weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const weakHas = SavedWeakMap.prototype.has, weakDelete = SavedWeakMap.prototype.delete;

export const MAX_DEPTH = 256;
export const MAX_VISITS = 1 << 18;

/** What a key with no own descriptor reads as, apart from an own data property whose value is undefined. */
const MISSING = freeze({ __proto__: null });

/** Defines `value` at `key` as plain data, through a descriptor with no prototype, so no setter runs.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  const entry = /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true });
  apply(define, undefined, [target, key, entry]);
}

/** The array index `key` names, as String writes one (0 to 2^32 - 2), else -1. @param {string} key */
function indexOf(key) {
  if (key.length === 0 || key.length > 10 || (key.length > 1 && apply(charCodeAt, key, [0]) === 48)) return -1;
  let index = 0;
  for (let i = 0; i < key.length; i++) {
    const c = apply(charCodeAt, key, [i]);
    if (c < 48 || c > 57) return -1;
    index = index * 10 + (c - 48);
  }
  return index < 0xffffffff ? index : -1;
}

/** @typedef {{ ok: boolean, copy: unknown, height: number }} Memo */
/** @typedef {{ copy: unknown, height: number }} Read */

/** A reader for one call. `read(value)` is a copy of `value` from its own enumerable data, or `unread` (this call's
 * own token) when an accessor, a cycle, a callable, another prototype, a lying list, a trap or the budget makes it
 * unreadable. */
export function sessionReader() {
  const stop = freeze({ __proto__: null });
  const budget = { __proto__: null, visits: 0 };
  const memo = construct(SavedWeakMap, []), active = construct(SavedWeakMap, []);

  /** @param {number} steps */
  const charge = (steps) => { budget.visits += steps; if (budget.visits > MAX_VISITS) throw stop; };
  /** Runs one read of the caller's object: whatever its traps throw becomes this call's token. @template T
   * @param {() => T} read @returns {T} */
  const trapped = (read) => { try { return read(); } catch { throw stop; } };
  /** The own value at `key`, MISSING when there is no own descriptor; an accessor is unreadable.
   * @param {object} object @param {string} key */
  const ownValue = (object, key) => {
    const entry = trapped(() => apply(describe, undefined, [object, key]));
    if (entry === undefined || entry.enumerable !== true) return MISSING;
    if (!apply(hasOwn, undefined, [entry, 'value'])) throw stop;
    return entry.value;
  };

  /** @param {object} object @param {number} depth @returns {{ copy: unknown, height: number }} */
  const copyOf = (object, depth) => {
    const proto = trapped(() => apply(protoOf, undefined, [object]));
    const list = trapped(() => apply(isArray, undefined, [object]));
    if (list ? proto !== ARRAY_PROTO : proto !== OBJECT_PROTO && proto !== null) throw stop;
    const keys = trapped(() => apply(ownKeys, undefined, [object]));
    const count = keys.length;
    charge(count);
    let height = 0;
    if (list) {
      // A list must be whole before any item is described: an integer length and exactly its indexes as keys.
      for (let i = 0; i < count; i++) if (typeof keys[i] !== 'string') throw stop;
      const length = trapped(() => apply(describe, undefined, [object, 'length']));
      if (length === undefined || !apply(hasOwn, undefined, [length, 'value'])) throw stop;
      const n = length.value;
      if (!apply(isInteger, undefined, [n]) || n < 0 || n > 0xffffffff || count !== n + 1) throw stop;
      for (let i = 0; i < count; i++) {
        const key = /** @type {string} */ (keys[i]), at = indexOf(key);
        if (key !== 'length' && !(at >= 0 && at < n)) throw stop;
      }
      /** @type {unknown[]} */ const copy = [];
      for (let i = 0; i < n; i++) {
        const raw = trapped(() => apply(describe, undefined, [object, '' + i]));
        if (raw === undefined || !apply(hasOwn, undefined, [raw, 'value']) || raw.enumerable !== true) throw stop;
        const item = visit(raw.value, depth + 1);
        if (item.height + 1 > height) height = item.height + 1;
        put(copy, i, item.copy);
      }
      return /** @type {Read} */ ({ __proto__: null, copy, height });
    }
    /** @type {Record<string, unknown>} */ const copy = /** @type {Record<string, unknown>} */ ({ __proto__: null });
    for (let i = 0; i < count; i++) {
      const key = keys[i];
      if (typeof key !== 'string') continue;
      const value = ownValue(object, key);
      if (value === MISSING) continue;
      const item = visit(value, depth + 1);
      if (item.height + 1 > height) height = item.height + 1;
      put(copy, key, item.copy);
    }
    return /** @type {Read} */ ({ __proto__: null, copy, height });
  };

  /** @param {unknown} value @param {number} depth @returns {{ copy: unknown, height: number }} */
  const visit = (value, depth) => {
    charge(1);
    if (depth > MAX_DEPTH) throw stop;
    // A callable is refused before any trap fires; a symbol is no data, as structuredClone holds.
    if (typeof value === 'function' || typeof value === 'symbol') throw stop;
    if (value === null || typeof value !== 'object') {
      return /** @type {Read} */ ({ __proto__: null, copy: value, height: 0 });
    }
    if (apply(weakHas, memo, [value])) {
      const seen = /** @type {Memo} */ (apply(weakGet, memo, [value]));
      if (!seen.ok || depth + seen.height > MAX_DEPTH) throw stop;
      return /** @type {Read} */ ({ __proto__: null, copy: seen.copy,
        height: seen.height });
    }
    if (apply(weakHas, active, [value])) throw stop;
    apply(weakSet, active, [value, true]);
    try {
      const done = copyOf(value, depth);
      apply(weakSet, memo, [value, /** @type {Memo} */ ({ __proto__: null, ok: true, ...done })]);
      return done;
    } catch (error) {
      apply(weakSet, memo, [value, /** @type {Memo} */ ({ __proto__: null, ok: false, copy: undefined, height: 0 })]);
      throw error;
    } finally {
      apply(weakDelete, active, [value]);
    }
  };

  return {
    unread: stop,
    /** @param {unknown} value @returns {unknown} */
    read(value) {
      try { return visit(value, 0).copy; } catch (error) {
        if (error === stop) return stop;
        throw error;
      }
    },
  };
}
