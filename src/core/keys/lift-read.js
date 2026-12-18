// What the key lift (lift.js) reads from its caller: the section, the target, the key event, the area, the boxes and
// the fx. Each object is read once per call, through one memo shared by every argument: one key list, one descriptor
// per key (`length` on a list included) and one prototype lookup, so no getter, setter or prototype member supplies a
// value, and one proxy passed twice is asked once. A key event may still be a browser KeyboardEvent: a member that is
// a getter on its class runs once, as group-lift.js reads one. Every value and every own key read counts against
// MAX_VISITS, and a copy deeper than MAX_DEPTH is refused: either is a RangeError of its own, never caught as a trap.
// A trap, a revoked proxy, a cycle or a list with holes is the one TypeError. Every built-in is taken at load.

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect;
const apply = REFLECT.apply, construct = REFLECT.construct, ownKeys = REFLECT.ownKeys;
const describe = REFLECT.getOwnPropertyDescriptor, define = REFLECT.defineProperty, protoOf = REFLECT.getPrototypeOf;
const hasOwn = GLOBAL.Object.hasOwn, isArray = GLOBAL.Array.isArray, isSafe = GLOBAL.Number.isSafeInteger;
const OBJECT = GLOBAL.Object.prototype, charCodeAt = GLOBAL.String.prototype.charCodeAt;
const SavedWeakMap = GLOBAL.WeakMap, SavedTypeError = GLOBAL.TypeError, SavedRangeError = GLOBAL.RangeError;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const weakHas = SavedWeakMap.prototype.has, weakDelete = SavedWeakMap.prototype.delete;

export const MAX_DEPTH = 1024;
export const MAX_VISITS = 1 << 16;
export const UNREADABLE = 'A key lift reads plain data only.';
export const TOO_MANY = `A key lift reads at most ${MAX_VISITS} values.`;
export const TOO_DEEP = `A key lift reads at most ${MAX_DEPTH} levels.`;

/** The one error for what cannot be read. */
export const unreadable = () => construct(SavedTypeError, [UNREADABLE]);

/** Defines `value` at `key` as plain data, through a descriptor with no prototype.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  const entry = /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true });
  apply(define, undefined, [target, key, entry]);
}

/** @param {unknown} value @returns {value is object} */
const isObject = (value) => (typeof value === 'object' && value !== null) || typeof value === 'function';

/** The array index `key` writes, as String writes one (0 to 2^32 - 2), else -1. @param {string} key */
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

/** @typedef {{ data: Record<string, unknown>, hidden: Record<string, unknown>, getters: Record<string, unknown>,
 *   names: string[], list: boolean, whole: boolean, length: number }} Raw */

/** One pass over an object's own keys, each described once. `data` holds the enumerable data, `hidden` the rest of
 * the data and `getters` each accessor's getter. On a list every own key counts, a symbol or a key with no
 * descriptor too: it is whole when its own data `length` is a safe integer to 2^32 - 1, its keys are exactly the
 * length and `length`, and each index below the length is own enumerable data. On a record `length` is a key like
 * the rest. Each key is charged before it is described. @param {object} value @param {() => void} charge
 * @returns {Raw} */
function readOnce(value, charge) {
  /** @type {Record<string, unknown>} */ const data = { __proto__: null }, hidden = { __proto__: null };
  /** @type {Record<string, unknown>} */ const getters = { __proto__: null };
  /** @type {string[]} */ const names = [];
  const list = apply(isArray, undefined, [value]), keys = apply(ownKeys, undefined, [value]);
  let length = -1, indexes = 0, top = -1;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    charge();
    if (typeof key !== 'string') continue;
    const entry = apply(describe, undefined, [value, key]);
    if (entry === undefined) continue;
    const plain = apply(hasOwn, undefined, [entry, 'value']);
    if (!plain) put(getters, key, entry.get);
    else if (list && key === 'length') length = typeof entry.value === 'number' ? entry.value : -1;
    if (!plain || (list && key === 'length')) continue;
    if (entry.enumerable !== true) { put(hidden, key, entry.value); continue; }
    put(data, key, entry.value);
    put(names, names.length, key);
    const index = list ? indexOf(key) : -1;
    if (index >= 0) indexes++;
    if (index > top) top = index;
  }
  const whole = list && apply(isSafe, undefined, [length]) && length >= 0 && length <= 0xffffffff &&
    keys.length === length + 1 && indexes === length && top < length;
  return /** @type {Raw} */ ({ __proto__: null, data, hidden, getters, names, list, whole, length });
}

/** A reader for one call, shared by every argument of that call. */
export function liftReader() {
  const raws = construct(SavedWeakMap, []), protos = construct(SavedWeakMap, []), got = construct(SavedWeakMap, []);
  const copies = construct(SavedWeakMap, []), active = construct(SavedWeakMap, []);
  let visits = 0, over = false;

  /** Counts `n` more reads against the cap, outside a trap's catch. @param {number} n */
  const count = (n) => {
    visits += n;
    if (visits > MAX_VISITS) { over = true; throw construct(SavedRangeError, [TOO_MANY]); }
  };
  const charge = () => count(1);

  /** @param {object} value @returns {Raw} */
  const raw = (value) => {
    if (!apply(weakHas, raws, [value])) {
      /** @type {Raw | null} */ let read = null;
      try { read = readOnce(value, charge); } catch { read = null; }
      // The cap is its own error: a trap's catch never turns it into the unreadable one.
      if (over) throw construct(SavedRangeError, [TOO_MANY]);
      apply(weakSet, raws, [value, read]);
    }
    const read = apply(weakGet, raws, [value]);
    if (read === null) throw unreadable();
    return read;
  };

  /** @param {object} value @returns {unknown} */
  const proto = (value) => {
    if (!apply(weakHas, protos, [value])) {
      let next = null, ok = true;
      try { next = apply(protoOf, undefined, [value]); } catch { ok = false; }
      apply(weakSet, protos, [value, ok ? next : unreadable]);
    }
    const next = apply(weakGet, protos, [value]);
    if (next === unreadable) throw unreadable();
    return next;
  };

  /** An object's own enumerable data, with no prototype; a value that is no object has none. @param {unknown} value
   * @returns {Record<string, unknown>} */
  const record = (value) => {
    count(1);
    return isObject(value) ? raw(value).data : { __proto__: null };
  };

  /** Whether `value` is a list (a revoked proxy is unreadable). @param {unknown} value */
  const isList = (value) => isObject(value) && raw(value).list;

  /** A whole list's items, in a fresh list; anything else is unreadable. @param {unknown} value @returns {unknown[]} */
  const list = (value) => {
    count(1);
    const own = isObject(value) ? raw(value) : null;
    if (own === null || !own.whole) throw unreadable();
    /** @type {unknown[]} */ const items = [];
    for (let i = 0; i < own.length; i++) { count(1); put(items, i, own.data[`${i}`]); }
    return items;
  };

  /** A member of a key event: own data, or a getter on its class (never Object.prototype's), run once.
   * @param {unknown} event @param {string} key @returns {unknown} */
  const field = (event, key) => {
    count(1);
    for (let at = event, n = 0; isObject(at) && at !== OBJECT && n < 32; n++) {
      const own = raw(at);
      if (at !== event) {
        const maker = apply(hasOwn, undefined, [own.hidden, 'constructor']) ? own.hidden.constructor
          : own.data.constructor;
        if (!isObject(maker) || raw(maker).hidden.prototype !== at) return undefined;
      }
      if (apply(hasOwn, undefined, [own.data, key])) return own.data[key];
      if (apply(hasOwn, undefined, [own.hidden, key])) return own.hidden[key];
      if (apply(hasOwn, undefined, [own.getters, key])) {
        const getter = own.getters[key];
        return at === event || typeof getter !== 'function' ? undefined : run(event, key, getter);
      }
      at = proto(at);
    }
    return undefined;
  };

  /** A class getter's value for `event`, run once per key. @param {object} event @param {string} key
   * @param {Function} getter */
  const run = (event, key, getter) => {
    if (!apply(weakHas, got, [event])) apply(weakSet, got, [event, { __proto__: null }]);
    const values = apply(weakGet, got, [event]);
    if (!apply(hasOwn, undefined, [values, key])) {
      let value, ok = true;
      try { value = apply(getter, event, []); } catch { ok = false; }
      if (!ok) throw unreadable();
      put(values, key, value);
    }
    return values[key];
  };

  /** @typedef {{ out: unknown, height: number }} Copied */
  /** A plain copy of own enumerable data and its height in levels; a shared object is copied once and reused only
   * where its height still fits under MAX_DEPTH. A function, a symbol, a cycle or a list that is not whole is
   * unreadable. A list's item keeps its own index, whatever order its keys were listed in.
   * @param {unknown} value @param {number} depth @returns {Copied} */
  const copy = (value, depth) => {
    count(1);
    if (typeof value === 'function' || typeof value === 'symbol') throw unreadable();
    if (value === null || typeof value !== 'object') {
      return /** @type {Copied} */ ({ __proto__: null, out: value, height: 0 });
    }
    if (apply(weakHas, active, [value])) throw unreadable();
    /** @type {Copied | undefined} */ const done = apply(weakGet, copies, [value]);
    const height = done === undefined ? 1 : done.height;
    if (depth + height > MAX_DEPTH) throw construct(SavedRangeError, [TOO_DEEP]);
    if (done !== undefined) return done;
    const own = raw(value);
    if (own.list && !own.whole) throw unreadable();
    apply(weakSet, active, [value, true]);
    /** @type {Record<string, unknown> | unknown[]} */ const out = own.list ? [] : {};
    let below = 0;
    for (let i = 0; i < own.names.length; i++) {
      const name = own.names[i], kid = copy(own.data[name], depth + 1);
      put(out, own.list ? indexOf(name) : name, kid.out);
      if (kid.height > below) below = kid.height;
    }
    apply(weakDelete, active, [value]);
    const made = /** @type {Copied} */ ({ __proto__: null, out, height: below + 1 });
    apply(weakSet, copies, [value, made]);
    return made;
  };

  return { record, isList, list, field, copy: (/** @type {unknown} */ value) => copy(value, 0).out };
}
