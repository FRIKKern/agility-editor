// What mail-sanitize.js reads from its caller: each call's options. Every object is described once per call, through
// one memo shared by every value the options hold: its prototype, whether it is a list, one key list and one descriptor
// per key, so no getter, setter, prototype member or second answer from a proxy reaches the sanitizer. Copies have no
// prototype. Every visit costs one step of the call's own budget, and so does every listed key, before a descriptor
// is read; a read past MAX_VISITS steps or MAX_DEPTH levels is unreadable, never a hang or a stack overflow. What a
// read finds unreadable stays unreadable for that reader, with no second trap. Every built-in is taken at load.

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, ObjectCtor = GLOBAL.Object, ArrayCtor = GLOBAL.Array;
export const apply = REFLECT.apply, construct = REFLECT.construct;
const ownKeys = REFLECT.ownKeys, freeze = ObjectCtor.freeze, describe = REFLECT.getOwnPropertyDescriptor;
const define = REFLECT.defineProperty, protoOf = REFLECT.getPrototypeOf, setProto = REFLECT.setPrototypeOf;
const hasOwn = ObjectCtor.hasOwn, isArray = ArrayCtor.isArray, isInteger = GLOBAL.Number.isInteger;
const OBJECT_PROTO = ObjectCtor.prototype, ARRAY_PROTO = ArrayCtor.prototype;
const SavedWeakMap = GLOBAL.WeakMap, weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const weakHas = SavedWeakMap.prototype.has, weakDelete = SavedWeakMap.prototype.delete;
const charCodeAt = GLOBAL.String.prototype.charCodeAt;

export const MAX_DEPTH = 256;
export const MAX_VISITS = 1 << 16;

/** Defines `value` at `key` as plain data, through a descriptor with no prototype, so no setter runs.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  const entry = /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true });
  apply(define, undefined, [target, key, entry]);
}

/** Appends `value` to one of this module's own lists, by its own length, so no Array.prototype member runs.
 * @template T @param {T[]} list @param {T} value */
export const append = (list, value) => put(list, list.length, value);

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

/** @typedef {{ copy: object, height: number }} Seen */
/** @typedef {{ list: boolean, length: number, names: PropertyKey[], values: unknown[] }} Raw */
/** @typedef {{ value: unknown, height: number }} Visit */
/** A visit's outcome, in a record with no prototype. @param {unknown} value @param {number} height @returns {Visit} */
const visited = (value, height) => /** @type {Visit} */ (/** @type {unknown} */ ({ __proto__: null, value, height }));

/** A reader for one call: `read(value)` is a copy of `value` from its own enumerable data, or `unread` (this reader's
 * own token) for what an accessor, a cycle, a function, another prototype, a lying list or a trap makes unreadable. */
export function sanitizeReader() {
  const budget = { __proto__: null, visits: 0, stop: freeze({ __proto__: null }) };
  const MISSING = freeze({ __proto__: null }), FAILED = freeze({ __proto__: null });
  const raws = construct(SavedWeakMap, []), copies = construct(SavedWeakMap, []);
  const active = construct(SavedWeakMap, []);

  /** @param {number} steps */
  const charge = (steps) => { budget.visits += steps; if (budget.visits > MAX_VISITS) throw budget.stop; };
  /** Runs a read of the caller's object: whatever its traps throw becomes this reader's token. @template T
   * @param {() => T} read @returns {T} */
  const trapped = (read) => { try { return read(); } catch { throw budget.stop; } };
  /** The own descriptor at `key`, or MISSING when there is none. @param {object} object @param {PropertyKey} key */
  const entryOf = (object, key) => {
    const entry = trapped(() => apply(describe, undefined, [object, key]));
    return entry === undefined ? MISSING : entry;
  };

  /** The one read of `object` this reader makes. A list must be whole: an integer length to 2^32 - 1 and exactly
   * its indexes and `length` as keys, all checked before an item is described. @param {object} object
   * @returns {Raw} */
  const rawOf = (object) => {
    const prior = apply(weakGet, raws, [object]);
    if (prior === FAILED) throw budget.stop;
    if (prior !== undefined) return /** @type {Raw} */ (prior);
    apply(weakSet, raws, [object, FAILED]);
    const proto = trapped(() => apply(protoOf, undefined, [object]));
    const list = trapped(() => apply(isArray, undefined, [object]));
    if (list ? proto !== ARRAY_PROTO : proto !== OBJECT_PROTO && proto !== null) throw budget.stop;
    const keys = trapped(() => apply(ownKeys, undefined, [object]));
    charge(keys.length);
    let length = 0;
    if (list) {
      for (let i = 0; i < keys.length; i++) if (typeof keys[i] !== 'string') throw budget.stop;
      const entry = entryOf(object, 'length');
      if (entry === MISSING || !apply(hasOwn, undefined, [entry, 'value'])) throw budget.stop;
      length = /** @type {PropertyDescriptor} */ (entry).value;
      if (!apply(isInteger, undefined, [length]) || length < 0 || length > 0xffffffff) throw budget.stop;
      if (keys.length !== length + 1) throw budget.stop;
      for (let i = 0; i < keys.length; i++) {
        const key = /** @type {string} */ (keys[i]), at = indexOf(key);
        if (key !== 'length' && !(at >= 0 && at < length)) throw budget.stop;
      }
    }
    const raw = /** @type {Raw} */ (/** @type {unknown} */ ({ __proto__: null, list, length, names: [], values: [] }));
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (list && key === 'length') continue;
      // Every own key is read, symbol or string, hidden or not, as `options.key` would find a hidden one.
      const found = entryOf(object, key);
      if (found === MISSING) throw budget.stop;
      const entry = /** @type {PropertyDescriptor} */ (found);
      if (list && entry.enumerable !== true) throw budget.stop;
      if (!apply(hasOwn, undefined, [entry, 'value'])) throw budget.stop;
      append(raw.names, list ? indexOf(/** @type {string} */ (key)) : key);
      append(raw.values, entry.value);
    }
    apply(weakSet, raws, [object, raw]);
    return raw;
  };

  /** @param {unknown} value @param {number} depth @returns {Visit} */
  const visit = (value, depth) => {
    charge(1);
    if (depth > MAX_DEPTH) throw budget.stop;
    if (typeof value === 'function') throw budget.stop;
    if (value === null || typeof value !== 'object') return visited(value, 0);
    if (apply(weakHas, active, [value])) throw budget.stop;
    if (apply(weakHas, copies, [value])) {
      const seen = /** @type {Seen} */ (apply(weakGet, copies, [value]));
      if (depth + seen.height > MAX_DEPTH) throw budget.stop;
      return visited(seen.copy, seen.height);
    }
    const raw = rawOf(value);
    /** @type {object} */ const copy = raw.list ? [] : { __proto__: null };
    if (raw.list) apply(setProto, undefined, [copy, null]);
    // A leaf or an empty object has height 0, so a fresh read and a reused copy meet one cap.
    let height = 0;
    apply(weakSet, active, [value, true]);
    for (let i = 0; i < raw.names.length; i++) {
      const item = visit(raw.values[i], depth + 1);
      if (item.height + 1 > height) height = item.height + 1;
      put(copy, raw.names[i], item.value);
    }
    apply(weakDelete, active, [value]);
    apply(weakSet, copies, [value, /** @type {Seen} */ ({ __proto__: null, copy, height })]);
    return visited(copy, height);
  };

  return {
    unread: budget.stop,
    /** @param {unknown} value */
    read: (value) => {
      try { return visit(value, 0).value; } catch (error) {
        if (error === budget.stop) return budget.stop;
        throw error;
      }
    },
  };
}

/** What readOptions gives for options it cannot read. */
export const UNREAD = freeze({ __proto__: null });

/** The options as own data with no prototype, or UNREAD for what a reader cannot read. A function is refused
 * before any trap fires. Anything else that is not a record (undefined, null, a primitive) holds no options, as
 * `options?.key` reads it; a list holds none of the option keys. The `input` is charged as one visit.
 * @param {unknown} options @param {unknown} [input]
 * @returns {Record<string, unknown> | typeof UNREAD} */
export function readOptions(options, input = undefined) {
  if (typeof options === 'function') return UNREAD;
  const reader = sanitizeReader();
  // The markup costs one visit of the same budget; an object given as markup is never read.
  if (reader.read(typeof input === 'string' ? input : undefined) === reader.unread) return UNREAD;
  const copy = reader.read(options);
  if (copy === reader.unread) return UNREAD;
  return copy !== null && typeof copy === 'object' ? /** @type {Record<string, unknown>} */ (copy)
    : /** @type {Record<string, unknown>} */ ({ __proto__: null });
}

/** `record`'s own value at `key`, never one a prototype supplies. @param {object} record @param {string} key */
export const own = (record, key) => apply(hasOwn, undefined, [record, key])
  ? /** @type {Record<string, unknown>} */ (record)[key] : undefined;

/** Whether `value` is a list copy, by the saved isArray. @param {unknown} value @returns {value is unknown[]} */
export const isList = (value) => apply(isArray, undefined, [value]);
