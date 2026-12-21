// What inline-bind-flow.js reads from its caller: the state and the options. Each object is described once per call,
// through one memo shared by every argument: its prototype, whether it is a list, one key list and one descriptor
// per key. A failed read is remembered too, so no trap runs twice. Every visit and every listed key costs one step of
// the call's own budget, the keys before any descriptor is read; a read past MAX_VISITS steps or MAX_DEPTH levels is
// unreadable, never a hang or a stack overflow. A copy keeps each slot's descriptor and its source's prototype (an
// ordinary or null-prototype record, or a list), so the field and binding verbs see the same data they always saw;
// only the document's own slots may be accessors, kept as given and never run. A function, a cycle, another
// prototype, a lying list or a trap that throws makes the whole read unreadable. Every built-in is taken at load.

import { OpRefused } from './place.js';

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, ObjectCtor = GLOBAL.Object, ArrayCtor = GLOBAL.Array;
const apply = REFLECT.apply, construct = REFLECT.construct, ownKeys = REFLECT.ownKeys, freeze = ObjectCtor.freeze;
const describe = REFLECT.getOwnPropertyDescriptor, define = REFLECT.defineProperty, protoOf = REFLECT.getPrototypeOf;
const create = ObjectCtor.create, hasOwn = ObjectCtor.hasOwn, isArray = ArrayCtor.isArray;
const isInteger = GLOBAL.Number.isInteger, charCodeAt = GLOBAL.String.prototype.charCodeAt;
const OBJECT_PROTO = ObjectCtor.prototype, ARRAY_PROTO = ArrayCtor.prototype, ErrorCtor = GLOBAL.Error;
const SavedWeakMap = GLOBAL.WeakMap, weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const weakHas = SavedWeakMap.prototype.has, weakDelete = SavedWeakMap.prototype.delete;

export const MAX_DEPTH = 256;
export const MAX_VISITS = 1 << 18;

/** What a key listed by ownKeys has when its descriptor is missing: a lying proxy, never an own `undefined`. */
const MISSING = /** @type {PropertyDescriptor} */ (/** @type {unknown} */ (freeze({ __proto__: null })));
/** What the memo holds for an object whose read failed. */
const FAILED = freeze({ __proto__: null });

/** @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key,
    { __proto__: null, value, writable: true, enumerable: true, configurable: true }]);
}

/** `record`'s own data value at `key`; never a prototype's, and never an accessor run.
 * @param {unknown} record @param {PropertyKey} key @returns {unknown} */
export function own(record, key) {
  if (record === null || typeof record !== 'object') return undefined;
  const slot = apply(describe, undefined, [record, key]);
  return slot !== undefined && apply(hasOwn, undefined, [slot, 'value']) ? slot.value : undefined;
}

/** An OpRefused made with the saved Error and own data fields, so no planted setter runs.
 * @param {string} code @param {string} message @param {unknown[]} [findings] */
export function refused(code, message, findings = []) {
  const error = construct(ErrorCtor, [message], OpRefused);
  put(error, 'name', 'OpRefused');
  put(error, 'code', code);
  put(error, 'findings', findings);
  return error;
}

/** The array index `key` names (0 to 2^32 - 2), else -1. @param {string} key */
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

/** @typedef {{ copy: object, height: number, accessors: boolean }} Seen */
/** @typedef {{ list: boolean, proto: object | null, keys: PropertyKey[], slots: PropertyDescriptor[] }} Raw */

/** A reader for one call. `read(value)` is a copy of `value`, or `unread` (this call's own token). `restore(value)`
 * puts back, in what the verbs return, the caller's own object wherever a copy this call made stands, so untouched
 * blocks and sections keep their identity; nothing of the caller's is read again. */
export function inlineReader() {
  const budget = { __proto__: null, visits: 0, stop: freeze({ __proto__: null }) };
  const raws = construct(SavedWeakMap, []), copies = construct(SavedWeakMap, []);
  const active = construct(SavedWeakMap, []), origins = construct(SavedWeakMap, []);

  /** @param {number} steps */
  const charge = (steps) => { budget.visits += steps; if (budget.visits > MAX_VISITS) throw budget.stop; };

  /** The one read of `object` this call makes; a list must be whole, checked before an item is described.
   * @param {object} object @returns {Raw} */
  const describeOnce = (object) => {
    const proto = apply(protoOf, undefined, [object]), list = apply(isArray, undefined, [object]);
    if (list ? proto !== ARRAY_PROTO : proto !== OBJECT_PROTO && proto !== null) throw budget.stop;
    const keys = apply(ownKeys, undefined, [object]);
    charge(keys.length);
    let measured = MISSING;
    if (list) {
      for (let i = 0; i < keys.length; i++) if (typeof keys[i] !== 'string') throw budget.stop;
      measured = apply(describe, undefined, [object, 'length']) ?? MISSING;
      if (measured === MISSING || !apply(hasOwn, undefined, [measured, 'value'])) throw budget.stop;
      const length = measured.value;
      if (!apply(isInteger, undefined, [length]) || length < 0 || length > 0xffffffff) throw budget.stop;
      if (keys.length !== length + 1) throw budget.stop;
      for (let i = 0; i < keys.length; i++) {
        const key = /** @type {string} */ (keys[i]), at = indexOf(key);
        if (key !== 'length' && !(at >= 0 && at < length)) throw budget.stop;
      }
    }
    const raw = /** @type {Raw} */ (/** @type {unknown} */ ({ __proto__: null, list, proto, keys: [], slots: [] }));
    for (let i = 0; i < keys.length; i++) {
      // A list's length was described once already, before any item.
      const entry = list && keys[i] === 'length' ? measured : apply(describe, undefined, [object, keys[i]]) ?? MISSING;
      if (entry === MISSING) throw budget.stop;
      const slot = /** @type {PropertyDescriptor} */ (/** @type {unknown} */ ({ __proto__: null,
        enumerable: entry.enumerable === true, configurable: entry.configurable === true }));
      if (apply(hasOwn, undefined, [entry, 'value'])) {
        slot.value = entry.value;
        slot.writable = entry.writable === true;
      } else {
        if (list) throw budget.stop;
        slot.get = entry.get;
        slot.set = entry.set;
      }
      put(raw.keys, i, keys[i]);
      put(raw.slots, i, slot);
    }
    return raw;
  };

  /** @param {object} object @returns {Raw} */
  const rawOf = (object) => {
    if (apply(weakHas, raws, [object])) {
      const known = apply(weakGet, raws, [object]);
      if (known === FAILED) throw budget.stop;
      return known;
    }
    try {
      const raw = describeOnce(object);
      apply(weakSet, raws, [object, raw]);
      return raw;
    } catch {
      apply(weakSet, raws, [object, FAILED]);
      throw budget.stop;
    }
  };

  /** @param {unknown} value @param {number} depth @param {boolean} lenient whether its own slots may be accessors
   * @returns {{ value: unknown, height: number }} */
  const visit = (value, depth, lenient) => {
    charge(1);
    if (depth > MAX_DEPTH) throw budget.stop;
    if (typeof value === 'function') throw budget.stop;
    if (value === null || typeof value !== 'object') return { value, height: 0 };
    if (apply(weakHas, active, [value])) throw budget.stop;
    if (apply(weakHas, copies, [value])) {
      const seen = /** @type {Seen} */ (apply(weakGet, copies, [value]));
      // The document may also stand elsewhere, unless it holds an accessor: those are kept only as its own slots.
      if ((seen.accessors && !lenient) || depth + seen.height > MAX_DEPTH) throw budget.stop;
      return { value: seen.copy, height: seen.height };
    }
    const raw = rawOf(value);
    const copy = raw.list ? construct(ArrayCtor, []) : apply(create, undefined, [raw.proto]);
    // A leaf, an empty record and an empty list have height 0, so a fresh read and a reused copy meet one cap.
    let height = 0, accessors = false;
    apply(weakSet, active, [value, true]);
    for (let i = 0; i < raw.keys.length; i++) {
      const key = raw.keys[i], slot = raw.slots[i];
      const entry = /** @type {PropertyDescriptor} */ (/** @type {unknown} */ ({ __proto__: null,
        enumerable: slot.enumerable, configurable: slot.configurable }));
      if (apply(hasOwn, undefined, [slot, 'value'])) {
        const item = raw.list && key === 'length' ? { value: slot.value, height: 0 }
          : visit(slot.value, depth + 1, depth === 0 && key === 'doc');
        if (!(raw.list && key === 'length') && item.height + 1 > height) height = item.height + 1;
        entry.value = item.value;
        entry.writable = slot.writable;
      } else {
        if (!lenient) throw budget.stop;
        accessors = true;
        entry.get = slot.get;
        entry.set = slot.set;
      }
      if (!apply(define, undefined, [copy, key, entry])) throw budget.stop;
    }
    apply(weakDelete, active, [value]);
    apply(weakSet, copies, [value, /** @type {Seen} */ ({ __proto__: null, copy, height, accessors })]);
    apply(weakSet, origins, [copy, value]);
    return { value: copy, height };
  };

  /** Puts the caller's objects back for this call's copies; an object the verbs made is rebuilt only when a copy
   * stands inside it. @param {unknown} value @param {WeakMap<object, unknown>} done @returns {unknown} */
  const back = (value, done) => {
    if (value === null || typeof value !== 'object') return value;
    if (apply(weakHas, origins, [value])) return apply(weakGet, origins, [value]);
    if (apply(weakHas, done, [value])) return apply(weakGet, done, [value]);
    apply(weakSet, done, [value, value]);
    const keys = apply(ownKeys, undefined, [value]), slots = [];
    let changed = false;
    for (let i = 0; i < keys.length; i++) {
      const slot = apply(describe, undefined, [value, keys[i]]);
      const entry = /** @type {PropertyDescriptor} */ (/** @type {unknown} */ ({ __proto__: null,
        enumerable: slot.enumerable, configurable: slot.configurable }));
      if (apply(hasOwn, undefined, [slot, 'value'])) {
        entry.value = back(slot.value, done);
        entry.writable = slot.writable;
        if (entry.value !== slot.value) changed = true;
      } else {
        entry.get = slot.get;
        entry.set = slot.set;
      }
      put(slots, i, entry);
    }
    if (!changed) return value;
    const out = apply(isArray, undefined, [value]) ? construct(ArrayCtor, [])
      : apply(create, undefined, [apply(protoOf, undefined, [value])]);
    for (let i = 0; i < keys.length; i++) apply(define, undefined, [out, keys[i], slots[i]]);
    apply(weakSet, done, [value, out]);
    return out;
  };

  return {
    unread: budget.stop,
    /** @param {unknown} value */
    read: (value) => {
      try { return visit(value, 0, false).value; } catch (error) {
        if (error === budget.stop) return budget.stop;
        throw error;
      }
    },
    /** @template T @param {T} value @returns {T} */
    restore: (value) => /** @type {T} */ (back(value, construct(SavedWeakMap, []))),
  };
}
