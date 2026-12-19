// What inspector-fields.js reads from its caller: the state, its section, blocks, schema, fields and doc, the
// selected block's binding, the action and the options. One reader serves one call. Each object is described once,
// on first use, into one WeakMap memo that caches failure too: its prototype, whether it is a list, one key list and
// one descriptor per key, string and symbol, enumerable or not. The memo is checked before any live check, and a
// callable is refused before any trap runs. The caller's objects keep their identity, as on main, so an undo still
// knows its block; a value handed on (the stored value, the selected block, a field, the options) is a copy.
// Every read, listed key and copied value costs one step of the call's own budget; a list's `length` is one more
// step, and a copy walks it one level deeper. A shared value copies once, and each later walk of it is charged its
// whole size and checked for depth. Past MAX_VISITS steps or MAX_DEPTH levels a read is unreadable, never a hang.
// Every built-in is taken at load.

import { invalidContent, put } from './inspector-fields-data.js';

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, ObjectCtor = GLOBAL.Object, ArrayCtor = GLOBAL.Array;
const apply = REFLECT.apply, construct = REFLECT.construct, ownKeys = REFLECT.ownKeys, define = REFLECT.defineProperty;
const describe = REFLECT.getOwnPropertyDescriptor, protoOf = REFLECT.getPrototypeOf;
const create = ObjectCtor.create, freeze = ObjectCtor.freeze, hasOwn = ObjectCtor.hasOwn, isArray = ArrayCtor.isArray;
const OBJECT_PROTO = ObjectCtor.prototype, ARRAY_PROTO = ArrayCtor.prototype;
const SavedWeakMap = GLOBAL.WeakMap, weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const weakHas = SavedWeakMap.prototype.has;

export const MAX_DEPTH = 64;
export const MAX_VISITS = 1 << 16;

/** What the memo holds for an object whose read failed. */
const FAILED = freeze({ __proto__: null });

/** The descriptor's own flag; a planted Object.prototype member never supplies one. @param {object} entry
 * @param {string} key */
const flag = (entry, key) => apply(hasOwn, undefined, [entry, key])
  && /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (entry))[key] === true;

/** @typedef {{ data: boolean, value: unknown, writable: boolean, enumerable: boolean, configurable: boolean }} Slot */
/** @typedef {{ list: boolean, proto: object | null, keys: PropertyKey[], slots: Record<PropertyKey, Slot>,
 *   copy: unknown, height: number, weight: number, active: boolean, broken: boolean }} Node */
/** @typedef {{ height: number, weight: number }} Size */

/** A reader for one call. Nothing it holds, its stop token included, leaves the call. */
export function inspectorReader() {
  const budget = { __proto__: null, visits: 0 }, stop = freeze({ __proto__: null });
  const memo = construct(SavedWeakMap, []);

  /** @param {number} steps */
  const charge = (steps) => { budget.visits += steps; if (budget.visits > MAX_VISITS) throw stop; };

  /** The one description of `object` this call makes. @param {object} object @returns {Node} */
  const describeOnce = (object) => {
    if (typeof object === 'function') throw stop;
    const list = apply(isArray, undefined, [object]), proto = apply(protoOf, undefined, [object]);
    const keys = apply(ownKeys, undefined, [object]);
    charge(keys.length);
    const node = /** @type {Node} */ (/** @type {unknown} */ ({ __proto__: null, list, proto, keys: [],
      slots: apply(create, undefined, [null]), copy: undefined, height: 0, weight: 0, active: false, broken: false }));
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], entry = apply(describe, undefined, [object, key]);
      // A key listed but never described is a lying proxy.
      if (entry === undefined) throw stop;
      const data = apply(hasOwn, undefined, [entry, 'value']);
      put(node.keys, i, key);
      put(node.slots, key, { __proto__: null, data, value: data ? entry.value : undefined,
        writable: flag(entry, 'writable'), enumerable: flag(entry, 'enumerable'),
        configurable: flag(entry, 'configurable') });
    }
    return node;
  };

  /** The memo first, failure included. @param {object} object @returns {Node} */
  const nodeOf = (object) => {
    if (apply(weakHas, memo, [object])) {
      const known = apply(weakGet, memo, [object]);
      if (known === FAILED) throw stop;
      return /** @type {Node} */ (known);
    }
    try {
      const node = describeOnce(object);
      apply(weakSet, memo, [object, node]);
      return node;
    } catch {
      apply(weakSet, memo, [object, FAILED]);
      throw stop;
    }
  };

  /** `value`'s description, or null for a primitive or an unreadable object. One step. @param {unknown} value */
  const read = (value) => {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return null;
    try {
      charge(1);
      return nodeOf(value);
    } catch {
      return null;
    }
  };

  /** A described object walked once more: its keys charged again, or invalidContent() thrown past the budget.
   * @param {unknown} record @returns {Node} */
  const walk = (record) => {
    const node = read(record);
    try {
      if (node === null) throw stop;
      charge(node.keys.length);
      if (node.list) lengthOf(node);
      return node;
    } catch {
      throw invalidContent();
    }
  };

  /** @param {Node} node @param {PropertyKey} key @returns {Slot | undefined} */
  const slotOf = (node, key) => apply(hasOwn, undefined, [node.slots, key]) ? node.slots[key] : undefined;

  /** A list's own length, a data number from 0 to 2^32 - 1, checked before any `length` is defined on a copy, so
   * no coercion (a callable's trap, a planted Symbol.toPrimitive) runs; else the read stops. @param {Node} node */
  const lengthOf = (node) => {
    const slot = slotOf(node, 'length'), size = slot === undefined || !slot.data ? undefined : slot.value;
    if (typeof size !== 'number' || size >>> 0 !== size) throw stop;
    return size;
  };

  /** @param {unknown} value */
  const plainNode = (value) => {
    const node = typeof value === 'object' ? read(value) : null;
    return node !== null && (node.proto === OBJECT_PROTO || node.proto === null) ? node : null;
  };

  /** A list's own data length when it holds exactly that many own data indexes and nothing else, else -1. The
   * length is one more step. @param {unknown} value */
  const dataList = (value) => {
    const node = typeof value === 'object' ? read(value) : null;
    if (node === null || !node.list || node.proto !== ARRAY_PROTO) return -1;
    /** @type {number} */ let size;
    try {
      // The length is one more step; the scan of its keys is charged every time, a list met again included.
      charge(1 + node.keys.length);
      size = lengthOf(node);
    } catch {
      return -1;
    }
    if (node.keys.length !== size + 1) return -1;
    for (let i = 0; i < size; i++) if (!slotOf(node, i)?.data) return -1;
    return size;
  };

  /** Copies `value` as own data, keeping each slot's flags and its source's prototype, as main's snapshot did.
   * @param {unknown} value @param {number} depth @param {Size} out @returns {unknown} */
  const copyOf = (value, depth, out) => {
    charge(1);
    if (depth > MAX_DEPTH) throw stop;
    if (value === null || value === undefined || typeof value === 'string' || typeof value === 'number'
      || typeof value === 'boolean') { out.height = 0; out.weight = 1; return value; }
    if (typeof value !== 'object') throw stop;
    const node = nodeOf(value);
    if (node.proto !== OBJECT_PROTO && node.proto !== null && !(node.list && node.proto === ARRAY_PROTO)) throw stop;
    if (node.active || node.broken) throw stop;
    if (node.list) lengthOf(node);
    if (node.copy !== undefined) {
      // A shared value: walked again at its whole size, and its height checked from here.
      charge(node.weight);
      if (depth + node.height > MAX_DEPTH) throw stop;
      out.height = node.height; out.weight = node.weight;
      return node.copy;
    }
    const copy = node.list ? construct(ArrayCtor, []) : apply(create, undefined, [node.proto]);
    const inner = /** @type {Size} */ ({ __proto__: null, height: 0, weight: 0 });
    let height = 0, weight = 1 + node.keys.length;
    node.active = true;
    try {
      for (let i = 0; i < node.keys.length; i++) {
        // A list's length is a slot like any other: charged, and one level deeper.
        const key = node.keys[i], slot = node.slots[key];
        if (!slot.data) throw stop;
        const item = copyOf(slot.value, depth + 1, inner);
        if (inner.height + 1 > height) height = inner.height + 1;
        weight += inner.weight;
        const entry = { __proto__: null, value: item, writable: slot.writable, enumerable: slot.enumerable,
          configurable: slot.configurable };
        if (!apply(define, undefined, [copy, key, entry])) throw stop;
      }
    } catch {
      node.broken = true;
      throw stop;
    } finally {
      node.active = false;
    }
    node.copy = copy; node.height = height; node.weight = weight;
    out.height = height; out.weight = weight;
    return copy;
  };

  return {
    /** Whether this call has gone past its budget. Every read after that is unreadable, so the caller answers as for
     * an unreadable state instead of the half it read. */
    spent: () => budget.visits > MAX_VISITS,
    /** `record`'s own data value at `key`, never a prototype's or a getter's. @param {unknown} record
     * @param {PropertyKey} key @returns {unknown} */
    own(record, key) {
      const node = read(record), slot = node === null ? undefined : slotOf(node, key);
      return slot !== undefined && slot.data ? slot.value : undefined;
    },
    /** An object whose prototype is Object's or none, as main's `plain`. @param {unknown} value */
    plain: (value) => plainNode(value) !== null,
    /** A plain object whose every own slot is data. @param {unknown} value */
    dataRecord(value) {
      const node = plainNode(value);
      if (node === null) return false;
      // Every scan of the keys is charged, a record met again included.
      try { charge(node.keys.length); } catch { return false; }
      for (let i = 0; i < node.keys.length; i++) if (!node.slots[node.keys[i]].data) return false;
      return true;
    },
    dataList,
    /** A new ordinary object with a data record's own enumerable data, as an object spread; invalidContent() past
     * the budget.
     * @param {unknown} record @returns {Record<PropertyKey, unknown>} */
    spread(record) {
      const node = walk(record), copy = /** @type {Record<PropertyKey, unknown>} */ ({});
      for (let i = 0; i < node.keys.length; i++) {
        const key = node.keys[i], slot = node.slots[key];
        if (slot.enumerable) put(copy, key, slot.value);
      }
      return copy;
    },
    /** A data record's own slots on a new object, flags, prototype and values kept; invalidContent() past the budget.
     * @param {unknown} record
     * @returns {unknown} */
    shallow(record) {
      const node = walk(record);
      const copy = node.list ? construct(ArrayCtor, []) : apply(create, undefined, [node.proto]);
      for (let i = 0; i < node.keys.length; i++) {
        const key = node.keys[i], slot = node.slots[key];
        apply(define, undefined, [copy, key, { __proto__: null, value: slot.value, writable: slot.writable,
          enumerable: slot.enumerable, configurable: slot.configurable }]);
      }
      return copy;
    },
    /** A whole copy of `value` as own data, or invalidContent() thrown. @param {unknown} value @returns {unknown} */
    snapshot(value) {
      try {
        return copyOf(value, 0, /** @type {Size} */ ({ __proto__: null, height: 0, weight: 0 }));
      } catch {
        throw invalidContent();
      }
    },
  };
}

/** @typedef {ReturnType<typeof inspectorReader>} Reader */
