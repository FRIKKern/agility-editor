// What portable-bridge.js reads from its caller: the one document or payload a call is given. Each object is
// described once per call through one memo: whether it is a list, its prototype, one key list and one descriptor per
// key. A failed read is remembered too, so no trap runs twice. Every visit and every listed key costs one step of
// the call's own budget, the keys before any descriptor is read; a read past MAX_VISITS steps or MAX_DEPTH levels is
// refused at its path, never a hang or a stack overflow. The copy is made of null-prototype records and dense lists,
// so no planted prototype member answers a missing slot; the JSON data contract, its refusals and their order are
// the ones copyData keeps. `plain` turns the bridge's result back into ordinary records. Built-ins are taken at load.

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, ObjectCtor = GLOBAL.Object, ArrayCtor = GLOBAL.Array;
const apply = REFLECT.apply, construct = REFLECT.construct, ownKeys = REFLECT.ownKeys, remove = REFLECT.deleteProperty;
const describe = REFLECT.getOwnPropertyDescriptor, define = REFLECT.defineProperty, protoOf = REFLECT.getPrototypeOf;
const create = ObjectCtor.create, hasOwn = ObjectCtor.hasOwn, freeze = ObjectCtor.freeze, isArray = ArrayCtor.isArray;
const isFinite = GLOBAL.Number.isFinite, isSafeInteger = GLOBAL.Number.isSafeInteger;
const charCodeAt = GLOBAL.String.prototype.charCodeAt, trimOf = GLOBAL.String.prototype.trim;
const exec = GLOBAL.RegExp.prototype.exec, SavedTypeError = GLOBAL.TypeError;
const OBJECT_PROTO = ObjectCtor.prototype, ARRAY_PROTO = ArrayCtor.prototype, SavedWeakMap = GLOBAL.WeakMap;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const weakHas = SavedWeakMap.prototype.has, weakDelete = SavedWeakMap.prototype.delete;

export const MAX_DEPTH = 256;
export const MAX_VISITS = 1 << 18;
export const BRIDGE = 'agilityBridge';

const JSON_DATA = 'expected acyclic JSON data', LIMIT = 'expected JSON data within the read limits';
/** What the memo holds for an object whose read failed. */
const FAILED = freeze({ __proto__: null });

/** @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key,
    { __proto__: null, value, writable: true, enumerable: true, configurable: true }]);
}

/** @returns {Record<string, unknown>} */
export const record = () => apply(create, undefined, [null]);
/** @returns {unknown[]} */
export const list = () => construct(ArrayCtor, []);
/** @param {unknown[]} items @param {unknown} value */
export const append = (items, value) => put(items, items.length, value);
/** @param {unknown} value @returns {value is unknown[]} */
export const isList = (value) => apply(isArray, undefined, [value]);
/** A record of this module's copy: never a list, never a caller's object. @param {unknown} value
 * @returns {value is Record<string, unknown>} */
export const isRec = (value) => value !== null && typeof value === 'object' && !isList(value);
/** @param {object} value @param {PropertyKey} key */
export const has = (value, key) => apply(hasOwn, undefined, [value, key]);
/** @param {object} value @returns {string[]} */
export const keysOf = (value) => /** @type {string[]} */ (apply(ownKeys, undefined, [value]));
/** @param {object} value @param {PropertyKey} key */
export const drop = (value, key) => { apply(remove, undefined, [value, key]); };
/** @param {RegExp} pattern @param {string} text */
export const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;
/** @param {string} text */
export const trim = (text) => apply(trimOf, text, []);
/** A slot of the copy, or undefined for a primitive or a missing slot. @param {unknown} value @param {string} key */
export const own = (value, key) => value !== null && typeof value === 'object' && has(value, key)
  ? /** @type {Record<string, unknown>} */ (value)[key] : undefined;
/** Each of `source`'s slots onto `target`, in order, as data. @param {object} target @param {object} source */
export function assign(target, source) {
  const keys = keysOf(source);
  for (let i = 0; i < keys.length; i++) put(target, keys[i], /** @type {Record<string, unknown>} */ (source)[keys[i]]);
  return target;
}

/** A TypeError at `path`, made with the saved constructor and an own data `path`.
 * @param {string} path @param {string} message @returns {never} */
export function invalid(path, message) {
  const error = construct(SavedTypeError, [`${path}: ${message}`]);
  put(error, 'path', path);
  throw error;
}

const unreadable = () => construct(SavedTypeError, ['cannot be read as JSON data']);

/** The array index `key` names below `length`, else -1. @param {string} key @param {number} length */
function indexOf(key, length) {
  if (key.length === 0 || key.length > 16 || (key.length > 1 && apply(charCodeAt, key, [0]) === 48)) return -1;
  let index = 0;
  for (let i = 0; i < key.length; i++) {
    const c = apply(charCodeAt, key, [i]);
    if (c < 48 || c > 57) return -1;
    index = index * 10 + (c - 48);
  }
  return index < length ? index : -1;
}

/** Sorted by code unit as Array.prototype.sort sorts strings: a stable merge. @param {string[]} keys */
function sorted(keys) {
  const n = keys.length;
  let from = list();
  for (let i = 0; i < n; i++) put(from, i, keys[i]);
  for (let w = 1; w < n; w *= 2) {
    const to = list();
    for (let s = 0; s < n; s += 2 * w) {
      const mid = s + w < n ? s + w : n, end = s + 2 * w < n ? s + 2 * w : n;
      for (let i = s, j = mid, k = s; k < end; k++) put(to, k, i < mid && (j >= end || from[i] <= from[j]) ? from[i++]
        : from[j++]);
    }
    from = to;
  }
  return /** @type {string[]} */ (from);
}

/** @typedef {{ plain: boolean, list: boolean, problem: string, keys: string[], slots: { ok: boolean,
 *   value: unknown }[] }} Raw */

/** A reader for one call. `read(value, path)` is a copy of `value`; `plain(value)` an ordinary copy of the result. */
export function bridgeReader() {
  const raws = construct(SavedWeakMap, []), active = construct(SavedWeakMap, []);
  const budget = { __proto__: null, visits: 0, over: false };

  /** @param {number} steps @param {string} path */
  const charge = (steps, path) => {
    budget.visits += steps;
    if (budget.visits > MAX_VISITS) { budget.over = true; invalid(path, LIMIT); }
  };

  /** The one read of `object` this call makes. A trap that throws is caught by `rawOf`; a refusal is kept in
   * `problem` and raised by `visit`, in copyData's order. @param {object} object @param {string} path @returns {Raw} */
  const describeOnce = (object, path) => {
    const raw = /** @type {Raw} */ (/** @type {unknown} */ ({ __proto__: null, plain: false, list: false,
      problem: '', keys: list(), slots: list() }));
    raw.list = apply(isArray, undefined, [object]);
    const proto = apply(protoOf, undefined, [object]);
    raw.plain = raw.list ? proto === ARRAY_PROTO : proto === OBJECT_PROTO || proto === null;
    if (!raw.plain) return raw;
    const keys = apply(ownKeys, undefined, [object]);
    charge(keys.length, path);
    for (let i = 0; i < keys.length; i++) if (typeof keys[i] !== 'string') raw.problem = 'expected string keys';
    if (raw.problem) return raw;
    let names = /** @type {string[]} */ (keys);
    if (raw.list) {
      const measured = apply(describe, undefined, [object, 'length']);
      const length = measured !== undefined && apply(hasOwn, undefined, [measured, 'value']) ? measured.value : -1;
      let dense = apply(isSafeInteger, undefined, [length]) && length >= 0 && keys.length === length + 1;
      for (let i = 0; dense && i < keys.length; i++) dense = keys[i] === 'length' || indexOf(names[i], length) >= 0;
      if (!dense) { raw.problem = 'expected a dense list'; return raw; }
      names = /** @type {string[]} */ (list());
      for (let i = 0; i < length; i++) put(names, i, `${i}`);
    } else names = sorted(names);
    for (let i = 0; i < names.length; i++) {
      const entry = apply(describe, undefined, [object, names[i]]);
      const ok = entry !== undefined && entry.enumerable === true && apply(hasOwn, undefined, [entry, 'value']);
      put(raw.keys, i, names[i]);
      put(raw.slots, i, { __proto__: null, ok, value: ok ? entry.value : undefined });
    }
    return raw;
  };

  /** Cache first: an object read once, or failed once, is never touched again. @param {object} object
   * @param {string} path @returns {Raw} */
  const rawOf = (object, path) => {
    if (apply(weakHas, raws, [object])) {
      const known = apply(weakGet, raws, [object]);
      if (known === FAILED) throw unreadable();
      return known;
    }
    let raw;
    try {
      raw = describeOnce(object, path);
    } catch (error) {
      // Only the budget refuses with a path while reading; anything else was thrown by a trap.
      if (budget.over) throw error;
      apply(weakSet, raws, [object, FAILED]);
      throw unreadable();
    }
    apply(weakSet, raws, [object, raw]);
    return raw;
  };

  /** @param {unknown} value @param {string} path @param {number} depth @returns {unknown} */
  const visit = (value, path, depth) => {
    charge(1, path);
    if (depth > MAX_DEPTH) invalid(path, LIMIT);
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') return apply(isFinite, undefined, [value]) ? (value === 0 ? 0 : value)
      : invalid(path, JSON_DATA);
    if (typeof value !== 'object') return invalid(path, JSON_DATA);
    const raw = rawOf(value, path);
    if (!raw.plain || apply(weakHas, active, [value])) invalid(path, JSON_DATA);
    if (raw.problem) invalid(path, raw.problem);
    const copy = raw.list ? list() : record();
    apply(weakSet, active, [value, true]);
    for (let i = 0; i < raw.keys.length; i++) {
      const slot = raw.slots[i];
      if (!slot.ok) invalid(path, 'expected enumerable data properties');
      put(copy, raw.keys[i], visit(slot.value, `${path}.${raw.keys[i]}`, depth + 1));
    }
    apply(weakDelete, active, [value]);
    return copy;
  };

  /** @param {unknown} value @param {WeakMap<object, unknown>} done @returns {unknown} */
  const back = (value, done) => {
    if (value === null || typeof value !== 'object') return value;
    if (apply(weakHas, done, [value])) return apply(weakGet, done, [value]);
    const items = isList(value), out = items ? list() : {};
    apply(weakSet, done, [value, out]);
    const keys = keysOf(value);
    for (let i = 0; i < keys.length; i++) {
      const slot = /** @type {Record<string, unknown>} */ (value)[keys[i]];
      if (!(items && keys[i] === 'length')) put(out, keys[i], back(slot, done));
    }
    return out;
  };

  return {
    /** @param {unknown} value @param {string} path */
    read: (value, path) => visit(value, path, 0),
    /** @param {unknown} value @returns {Record<string, unknown>} */
    plain: (value) => /** @type {Record<string, unknown>} */ (back(value, construct(SavedWeakMap, []))),
  };
}
