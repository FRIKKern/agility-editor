// What shell-commands.js reads from its caller: the profile, surface, context, trigger, input and command rows.
// Each object is described once per call, through one memo shared by every argument that holds its copy and its
// failure alike: its prototype, whether it is a list, one key list and one descriptor per key, string and symbol,
// enumerable or not. Every visit, primitive and `undefined` included, and every listed key costs one step of the
// call's own budget, the keys before any descriptor is read; a read past MAX_VISITS steps or MAX_DEPTH levels is
// unreadable, never a hang or a stack overflow. A list's own `length` is a slot like any other: visited, charged
// and one level deeper. A copy keeps each slot's descriptor and its source's prototype (an ordinary or
// null-prototype record, or a list), so the field and turn-into verbs see the data they always saw. A
// function, an accessor, a cycle, another prototype, a lying or holed list, or a trap that throws makes the whole
// read unreadable, and a source that failed once fails again without a second trap. Every built-in is taken at load.

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, ObjectCtor = GLOBAL.Object, ArrayCtor = GLOBAL.Array;
const apply = REFLECT.apply, construct = REFLECT.construct, ownKeys = REFLECT.ownKeys, freeze = ObjectCtor.freeze;
const describe = REFLECT.getOwnPropertyDescriptor, define = REFLECT.defineProperty, protoOf = REFLECT.getPrototypeOf;
const create = ObjectCtor.create, hasOwn = ObjectCtor.hasOwn, isArray = ArrayCtor.isArray;
const isInteger = GLOBAL.Number.isInteger, charCodeAt = GLOBAL.String.prototype.charCodeAt;
const OBJECT_PROTO = ObjectCtor.prototype, ARRAY_PROTO = ArrayCtor.prototype;
const SavedWeakMap = GLOBAL.WeakMap, weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const weakHas = SavedWeakMap.prototype.has, weakDelete = SavedWeakMap.prototype.delete;

export const MAX_DEPTH = 64;
export const MAX_VISITS = 1 << 16;

/** What a key listed by ownKeys has when its descriptor is missing: a lying proxy, never an own `undefined`. */
const MISSING = /** @type {PropertyDescriptor} */ (/** @type {unknown} */ (freeze({ __proto__: null })));
/** What the memo holds for an object whose read failed. */
const FAILED = freeze({ __proto__: null });

/** Defines `value` at `key` as own data, so no planted setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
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

/** `record`'s own enumerable data value at `key`, as the binding check reads its own data.
 * @param {unknown} record @param {PropertyKey} key @returns {unknown} */
export function shown(record, key) {
  if (record === null || typeof record !== 'object') return undefined;
  const slot = apply(describe, undefined, [record, key]);
  return slot !== undefined && slot.enumerable === true && apply(hasOwn, undefined, [slot, 'value'])
    ? slot.value : undefined;
}

/** Whether `record` has `key` as its own slot. @param {unknown} record @param {PropertyKey} key */
export const owns = (record, key) => record !== null && typeof record === 'object'
  && apply(hasOwn, undefined, [record, key]);

/** Whether `value` is an object but no list. @param {unknown} value */
export const isRecordData = (value) => value !== null && typeof value === 'object'
  && !apply(isArray, undefined, [value]);

/** A list's own length, or -1 for anything else. @param {unknown} value */
export function sizeOf(value) {
  if (value === null || typeof value !== 'object' || !apply(isArray, undefined, [value])) return -1;
  const length = own(value, 'length');
  return typeof length === 'number' ? length : -1;
}

/** Whether the list holds `value`, by SameValueZero, as `includes` did. @param {unknown} list @param {unknown} value */
export function holds(list, value) {
  const size = sizeOf(list);
  for (let i = 0; i < size; i++) {
    const item = own(list, i);
    if (item === value || (item !== item && value !== value)) return true;
  }
  return false;
}

/** Appends `value` to `list` as own data. @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);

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

/** @typedef {{ list: boolean, proto: object | null, keys: PropertyKey[], slots: PropertyDescriptor[] }} Raw */
/** @typedef {{ copy: object, height: number }} Seen */

/** A reader for one call. `read(value)` is a copy of `value`, or `unread` (this call's own token). */
export function shellReader() {
  const budget = { __proto__: null, visits: 0, stop: freeze({ __proto__: null }) };
  const raws = construct(SavedWeakMap, []), copies = construct(SavedWeakMap, []), active = construct(SavedWeakMap, []);

  /** @param {number} steps */
  const charge = (steps) => { budget.visits += steps; if (budget.visits > MAX_VISITS) throw budget.stop; };

  /** The one read of `object` this call makes; a list must be whole, checked before an item is described.
   * @param {object} object @returns {Raw} */
  const describeOnce = (object) => {
    if (typeof object === 'function') throw budget.stop;
    const list = apply(isArray, undefined, [object]), proto = apply(protoOf, undefined, [object]);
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
      if (entry === MISSING || !apply(hasOwn, undefined, [entry, 'value'])) throw budget.stop;
      put(raw.keys, i, keys[i]);
      put(raw.slots, i, /** @type {PropertyDescriptor} */ (/** @type {unknown} */ ({ __proto__: null,
        value: entry.value, writable: entry.writable === true, enumerable: entry.enumerable === true,
        configurable: entry.configurable === true })));
    }
    return raw;
  };

  /** The memo first, so a source that failed or was revoked since reads as it did. @param {object} object */
  const rawOf = (object) => {
    if (apply(weakHas, raws, [object])) {
      const known = apply(weakGet, raws, [object]);
      if (known === FAILED) throw budget.stop;
      return /** @type {Raw} */ (known);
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

  /** @param {unknown} value @param {number} depth @returns {{ value: unknown, height: number }} */
  const visit = (value, depth) => {
    charge(1);
    if (depth > MAX_DEPTH) throw budget.stop;
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return { value, height: 0 };
    if (apply(weakHas, active, [value])) throw budget.stop;
    if (apply(weakHas, copies, [value])) {
      const seen = /** @type {Seen} */ (apply(weakGet, copies, [value]));
      if (depth + seen.height > MAX_DEPTH) throw budget.stop;
      return { value: seen.copy, height: seen.height };
    }
    const raw = rawOf(value);
    const copy = raw.list ? construct(ArrayCtor, []) : apply(create, undefined, [raw.proto]);
    let height = 0;
    apply(weakSet, active, [value, true]);
    for (let i = 0; i < raw.keys.length; i++) {
      // A list's length is visited like every other slot: charged, and one level deeper.
      const key = raw.keys[i], slot = raw.slots[i], item = visit(slot.value, depth + 1);
      if (item.height + 1 > height) height = item.height + 1;
      const entry = { __proto__: null, value: item.value, writable: slot.writable, enumerable: slot.enumerable,
        configurable: slot.configurable };
      if (!apply(define, undefined, [copy, key, entry])) throw budget.stop;
    }
    apply(weakDelete, active, [value]);
    apply(weakSet, copies, [value, /** @type {Seen} */ ({ __proto__: null, copy, height })]);
    return { value: copy, height };
  };

  return {
    unread: budget.stop,
    /** @param {unknown} value @returns {unknown} */
    read: (value) => {
      try { return visit(value, 0).value; } catch (error) {
        if (error === budget.stop) return budget.stop;
        throw error;
      }
    },
  };
}
