// What field-derived.js reads from its caller: the definitions, the doc, the bindings and an earlier result. One
// reader serves one public call and describes each object it meets once, through one memo shared by every argument:
// its prototype, whether it is a list, one key list and one descriptor per key. A failed read is remembered too, so a
// proxy whose trap threw, or that was revoked after its first read, reads the same way again and no trap runs twice.
// Every visit, every own-slot lookup (an absent or an explicit `undefined` one alike) and every comparison costs one
// step of the call's own budget; an object's whole key list is charged before any of its descriptors is read. A read
// past MAX_VISITS steps or MAX_DEPTH levels is refused, never a hang or a stack overflow. A record keeps only its own
// data slots: an accessor is listed as a key but holds nothing, and is never run. A list must be whole: an ordinary
// array whose own keys are exactly its indexes and its length, each a data slot; a sparse or lying list, an extra key
// or an accessor makes it unreadable. A function, a callable proxy included, is never described. Every built-in this
// file and field-derived.js use is taken at load, and every record and list they keep has a null prototype.

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, ObjectCtor = GLOBAL.Object, ArrayCtor = GLOBAL.Array;
export const apply = REFLECT.apply;
const construct = REFLECT.construct, ownKeys = REFLECT.ownKeys, describe = REFLECT.getOwnPropertyDescriptor;
const define = REFLECT.defineProperty, protoOf = REFLECT.getPrototypeOf, setProto = REFLECT.setPrototypeOf;
export const hasOwn = ObjectCtor.hasOwn, freeze = ObjectCtor.freeze;
const create = ObjectCtor.create, isArray = ArrayCtor.isArray, isInteger = GLOBAL.Number.isInteger;
const charCodeAt = GLOBAL.String.prototype.charCodeAt, ErrorCtor = GLOBAL.Error;
const OBJECT_PROTO = ObjectCtor.prototype, ARRAY_PROTO = ArrayCtor.prototype;
const SavedWeakMap = GLOBAL.WeakMap, weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const weakHas = SavedWeakMap.prototype.has;

export const MAX_DEPTH = 256;
export const MAX_VISITS = 1 << 20;
const UNREADABLE = 'Expected own data within the read limits';

/** @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key,
    { __proto__: null, value, writable: true, enumerable: true, configurable: true }]);
}
/** A list with no prototype, so no Array.prototype member is ever looked up on it. @returns {unknown[]} */
export function list() {
  const out = construct(ArrayCtor, []);
  apply(setProto, undefined, [out, null]);
  return out;
}
/** @param {unknown[]} target @param {unknown} value */
export const push = (target, value) => put(target, target.length, value);
/** @returns {Record<string, unknown>} */
export const record = () => apply(create, undefined, [null]);

/** What a Refusal holds, by the error that carries it; looked up with saved members, never `instanceof`. */
const FINDINGS = construct(SavedWeakMap, []);
/** @param {string} code @param {string} path @param {string} message @returns {never} */
export function refuse(code, path, message) {
  const error = construct(ErrorCtor, [message]), finding = { code, path, message };
  put(error, 'finding', finding);
  apply(weakSet, FINDINGS, [error, finding]);
  throw error;
}
/** The finding `error` carries, if field-derived refused with it. @param {unknown} error */
export const findingOf = (error) => error !== null && typeof error === 'object' && apply(weakHas, FINDINGS, [error])
  ? apply(weakGet, FINDINGS, [error]) : undefined;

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

/** @typedef {{ list: boolean, plain: boolean, keys: string[], data: Record<string, unknown>, items: unknown[] }} Raw */
/** @typedef {ReturnType<typeof derivedReader>} Reader */

/** A reader for one call. Each method refuses with `code` at `path` when its read fails. */
export function derivedReader() {
  const budget = { __proto__: null, visits: 0, stop: freeze({ __proto__: null }) };
  const raws = construct(SavedWeakMap, []), FAILED = freeze({ __proto__: null });
  /** @param {number} steps */
  const charge = (steps) => { budget.visits += steps; if (budget.visits > MAX_VISITS) throw budget.stop; };

  /** The one read of `object` this call makes. @param {object} object @returns {Raw} */
  const describeOnce = (object) => {
    const proto = apply(protoOf, undefined, [object]), isList = apply(isArray, undefined, [object]);
    const keys = apply(ownKeys, undefined, [object]);
    charge(keys.length);
    const raw = /** @type {Raw} */ (/** @type {unknown} */ ({ __proto__: null, list: isList,
      plain: !isList && (proto === OBJECT_PROTO || proto === null), keys: list(), data: record(), items: list() }));
    if (isList) {
      if (proto !== ARRAY_PROTO) throw budget.stop;
      for (let i = 0; i < keys.length; i++) if (typeof keys[i] !== 'string') throw budget.stop;
      const measured = apply(describe, undefined, [object, 'length']);
      if (measured === undefined || !apply(hasOwn, undefined, [measured, 'value'])) throw budget.stop;
      const length = measured.value;
      if (!apply(isInteger, undefined, [length]) || length < 0 || keys.length !== length + 1) throw budget.stop;
      for (let i = 0; i < keys.length; i++) {
        const key = /** @type {string} */ (keys[i]);
        if (key !== 'length' && !(indexOf(key) >= 0 && indexOf(key) < length)) throw budget.stop;
      }
      for (let i = 0; i < length; i++) {
        const slot = apply(describe, undefined, [object, `${i}`]);
        if (slot === undefined || !apply(hasOwn, undefined, [slot, 'value'])) throw budget.stop;
        // The list has no prototype, so a plain assignment meets no inherited setter.
        raw.items[i] = slot.value;
      }
      return raw;
    }
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') continue;
      const slot = apply(describe, undefined, [object, key]);
      if (slot === undefined) throw budget.stop;
      if (slot.enumerable === true) push(raw.keys, key);
      if (apply(hasOwn, undefined, [slot, 'value'])) put(raw.data, key, slot.value);
    }
    return raw;
  };

  /** The memo is asked first, so nothing live is touched again once an object was read or failed.
   * @param {object} object @returns {Raw} */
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

  /** @template T @param {() => T} read @param {string} code @param {string} path @returns {T} */
  const guard = (read, code, path) => {
    try { return read(); } catch (error) {
      if (error === budget.stop) refuse(code, path, UNREADABLE);
      throw error;
    }
  };

  return {
    /** One visit: `value`'s description, or undefined for a primitive or a function. Every visit costs a step.
     * @param {unknown} value @param {number} depth @param {string} code @param {string} path
     * @returns {Raw | undefined} */
    view: (value, depth, code, path) => guard(() => {
      charge(1);
      if (depth > MAX_DEPTH) throw budget.stop;
      return value === null || typeof value !== 'object' ? undefined : rawOf(value);
    }, code, path),
    /** `raw`'s own data value at `key`, for a record; one step whether the slot is there or not.
     * @param {Raw | undefined} raw @param {string} key @param {string} code @param {string} path */
    at: (raw, key, code, path) => guard(() => {
      charge(1);
      return raw !== undefined && !raw.list && apply(hasOwn, undefined, [raw.data, key]) ? raw.data[key] : undefined;
    }, code, path),
    /** `raw`'s item at `index`, for a list; one step. @param {Raw} raw @param {number} index
     * @param {string} code @param {string} path */
    item: (raw, index, code, path) => guard(() => { charge(1); return raw.items[index]; }, code, path),
    /** One comparison of two strings; one step. @param {string} a @param {string} b @param {string} code
     * @param {string} path */
    compare: (a, b, code, path) => guard(() => { charge(1); return a < b ? -1 : a > b ? 1 : 0; }, code, path),
  };
}
