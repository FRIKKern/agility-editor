// What remove-block.js reads from its caller: the section and the op. Each object is described once per call, through
// one memo shared by every argument: its prototype, whether it is a list, one key list and one descriptor per key, so
// no getter, setter, prototype member or second answer from a proxy reaches the verb. Copies have no prototype. Every
// visit costs one step of the call's own budget, and so does every listed key, before a descriptor is read; a read
// past MAX_VISITS steps or MAX_DEPTH levels is unreadable, never a hang or a stack overflow, in whatever order the
// paths reach a shared object. Every built-in is taken at load, so a page that replaces one later changes nothing.

import { checkTarget } from './insert-after.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Section} Section */

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, ObjectCtor = GLOBAL.Object, ArrayCtor = GLOBAL.Array;
const apply = REFLECT.apply, construct = REFLECT.construct, ownKeys = REFLECT.ownKeys, freeze = ObjectCtor.freeze;
const describe = REFLECT.getOwnPropertyDescriptor, define = REFLECT.defineProperty, protoOf = REFLECT.getPrototypeOf;
const setProto = REFLECT.setPrototypeOf, hasOwn = ObjectCtor.hasOwn, isArray = ArrayCtor.isArray;
const isInteger = GLOBAL.Number.isInteger;
const OBJECT_PROTO = ObjectCtor.prototype, ARRAY_PROTO = ArrayCtor.prototype;
const charCodeAt = GLOBAL.String.prototype.charCodeAt;
const ErrorCtor = GLOBAL.Error, trunc = GLOBAL.Math.trunc, max = GLOBAL.Math.max, min = GLOBAL.Math.min;
const SavedWeakMap = GLOBAL.WeakMap, weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const weakHas = SavedWeakMap.prototype.has, weakDelete = SavedWeakMap.prototype.delete;

export const MAX_DEPTH = 256;
export const MAX_VISITS = 1 << 16;

/** Defines `value` at `key` as plain data, through a descriptor with no prototype, so no setter runs.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  const entry = /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true });
  apply(define, undefined, [target, key, entry]);
}

/** `record`'s own value at `key`, never one a prototype supplies.
 * @param {unknown} record @param {PropertyKey} key @returns {unknown} */
export const own = (record, key) => apply(hasOwn, undefined, [record, key])
  ? /** @type {Record<PropertyKey, unknown>} */ (record)[key] : undefined;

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
/** @typedef {{ list: boolean, length: number, names: (string | number)[], values: unknown[], plain: boolean[] }} Raw */

/** A reader for one call: `read(value)` is a copy of `value` from its own enumerable data, or `unread` (this call's
 * own token) for what an accessor, a cycle, a function, another prototype, a lying list or a trap makes unreadable.
 * `shallow` copies one object's own data and leaves its values as given. Both go through one memo of single reads. */
export function removeReader() {
  const budget = { __proto__: null, visits: 0, stop: freeze({ __proto__: null }), fn: freeze({ __proto__: null }) };
  let lenient = false;
  const raws = construct(SavedWeakMap, []), copies = construct(SavedWeakMap, []);
  const active = construct(SavedWeakMap, []);

  /** @param {number} steps */
  const charge = (steps) => { budget.visits += steps; if (budget.visits > MAX_VISITS) throw budget.stop; };
  /** Runs a read of the caller's object: whatever its traps throw becomes this call's token. @template T
   * @param {() => T} read @returns {T} */
  const trapped = (read) => { try { return read(); } catch { throw budget.stop; } };

  /** The one read of `object` this call makes. A list must be whole: an integer length to 2^32 - 1 and exactly its
   * indexes and `length` as keys, checked before an item is described.
   * @param {object} object @returns {Raw} */
  const rawOf = (object) => {
    if (apply(weakHas, raws, [object])) return /** @type {Raw} */ (apply(weakGet, raws, [object]));
    const proto = trapped(() => apply(protoOf, undefined, [object]));
    const list = trapped(() => apply(isArray, undefined, [object]));
    if (list ? proto !== ARRAY_PROTO : proto !== OBJECT_PROTO && proto !== null) throw budget.stop;
    const keys = trapped(() => apply(ownKeys, undefined, [object]));
    charge(keys.length);
    let length = 0;
    if (list) {
      for (let i = 0; i < keys.length; i++) if (typeof keys[i] !== 'string') throw budget.stop;
      const entry = trapped(() => apply(describe, undefined, [object, 'length']));
      if (entry === undefined || !apply(hasOwn, undefined, [entry, 'value'])) throw budget.stop;
      length = entry.value;
      if (!apply(isInteger, undefined, [length]) || length < 0 || length > 0xffffffff) throw budget.stop;
      if (keys.length !== length + 1) throw budget.stop;
      for (let i = 0; i < keys.length; i++) {
        const key = /** @type {string} */ (keys[i]), at = indexOf(key);
        if (key !== 'length' && !(at >= 0 && at < length)) throw budget.stop;
      }
    }
    const raw = /** @type {Raw} */ (/** @type {unknown} */ (
      { __proto__: null, list, length, names: [], values: [], plain: [] }));
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string' || (list && key === 'length')) continue;
      const entry = trapped(() => apply(describe, undefined, [object, key]));
      if (entry === undefined || (list && entry.enumerable !== true)) throw budget.stop;
      if (entry.enumerable !== true) continue;
      const plain = apply(hasOwn, undefined, [entry, 'value']), n = raw.names.length;
      put(raw.names, n, list ? indexOf(key) : key);
      put(raw.values, n, plain ? entry.value : undefined);
      put(raw.plain, n, plain);
    }
    apply(weakSet, raws, [object, raw]);
    return raw;
  };

  /** @param {unknown} value @param {number} depth @param {boolean} deep
   * @returns {{ value: unknown, height: number }} */
  const visit = (value, depth, deep, top = false) => {
    charge(1);
    if (depth > MAX_DEPTH) throw budget.stop;
    // As an op's own field, a function is the `fn` token, for readCall to refuse.
    if (typeof value === 'function') { if (top) return { value: budget.fn, height: 0 }; throw budget.stop; }
    if (value === null || typeof value !== 'object') return { value, height: 0 };
    if (apply(weakHas, active, [value])) throw budget.stop;
    if (deep && apply(weakHas, copies, [value])) {
      const seen = /** @type {Seen} */ (apply(weakGet, copies, [value]));
      if (depth + seen.height > MAX_DEPTH) throw budget.stop;
      return { value: seen.copy, height: seen.height };
    }
    const raw = rawOf(value);
    /** @type {object} */ const copy = raw.list ? [] : { __proto__: null };
    if (raw.list) {
      put(copy, 'length', raw.length);
      apply(setProto, undefined, [copy, null]);
    }
    // A leaf has height 0, so a fresh read and a reused copy meet one cap.
    let height = 0;
    apply(weakSet, active, [value, true]);
    for (let i = 0; i < raw.names.length; i++) {
      // An op's accessor is left out unread, as a key the verb never reads; anything read deeply refuses it.
      if (!raw.plain[i]) { if (deep) throw budget.stop; continue; }
      const item = deep ? visit(raw.values[i], depth + 1, true, lenient && depth === 0)
        : (charge(1), { value: typeof raw.values[i] === 'function' ? budget.fn : raw.values[i], height: 0 });
      if (item.height + 1 > height) height = item.height + 1;
      put(copy, raw.names[i], item.value);
    }
    apply(weakDelete, active, [value]);
    if (deep) apply(weakSet, copies, [value, /** @type {Seen} */ ({ __proto__: null, copy, height })]);
    return { value: copy, height };
  };

  /** @param {unknown} value @param {boolean} deep */
  const run = (value, deep, op = false) => {
    lenient = op;
    try { return visit(value, 0, deep).value; } catch (error) {
      if (error === budget.stop) return budget.stop;
      throw error;
    }
  };
  return {
    unread: budget.stop,
    fn: budget.fn,
    /** @param {unknown} value @param {boolean} [op] */ read: (value, op) => run(value, true, op),
    /** @param {unknown} value */ shallow: (value) => run(value, false, true),
  };
}

/** An OpRefused built with the saved Error and own data fields. @param {string} code @param {string} message */
export function refused(code, message) {
  const error = construct(ErrorCtor, [message], OpRefused);
  put(error, 'name', 'OpRefused');
  put(error, 'code', code);
  put(error, 'findings', []);
  return error;
}

/** @param {unknown} v @returns {v is Record<string, unknown>} */
export const isObject = (v) => v !== null && typeof v === 'object';
/** Text for a refusal, as a template writes a primitive; an object is never asked. @param {unknown} v */
export const shown = (v) => loud(v) ? 'an object' : `${/** @type {string} */ (v)}`;
/** Whether a template would run code on `v` or throw: an object, a function or a symbol. @param {unknown} v */
const loud = (v) => isObject(v) || typeof v === 'function' || typeof v === 'symbol';

/** The op, then the section, each read once through one reader; what cannot be read is refused as checkTarget
 * refuses what is not an op or a section. @param {unknown} section @param {unknown} op @param {string} verb
 * @param {boolean} deep whether the op's values are read too */
export function readCall(section, op, verb, deep) {
  const reader = removeReader(), o = deep ? reader.read(op, true) : reader.shallow(op);
  if (!isObject(o) || o === reader.unread || apply(isArray, undefined, [o]) || own(o, 'op') !== verb)
    throw refused('op', `expected a ${verb} op`);
  const names = apply(ownKeys, undefined, [o]);
  for (let i = 0; i < names.length; i++)
    if (own(o, names[i]) === reader.fn && names[i] !== 'section') throw refused('op', `expected a ${verb} op`);
  const s = reader.read(section);
  if (s === reader.unread) throw refused('section', 'expected a section with a list of blocks');
  // checkTarget writes these two into its refusal, so neither may be an object.
  const target = own(o, 'section'), plain = isObject(s) && !apply(isArray, undefined, [s]);
  const id = plain ? own(s, 'id') : undefined, block = own(o, 'block');
  if (plain && apply(isArray, undefined, [own(s, 'blocks')]) && target !== undefined && (loud(target) || loud(id)))
    throw refused('section', `the op is for section ${shown(target)}, not ${shown(id)}`);
  checkTarget(s, o, verb);
  // A restore splices at its index and keys places by its block's id.
  if (deep && (loud(own(o, 'index')) || (isObject(block) && loud(own(block, 'id')))))
    throw refused('block', 'The removed block no longer fits at its original position.');
  return { s: /** @type {Section} */ (s), o };
}

/** A copy of `list` with `count` items taken out at `start` and `items` put there, `start` read as splice reads it
 * (a negative one from the end); holes stay holes.
 * @param {unknown[]} list @param {unknown} start @param {number} count @param {unknown[]} items */
export function spliced(list, start, count, items) {
  /** @type {unknown[]} */ const out = [];
  const n = trunc(+(/** @type {number} */ (start))) || 0;
  const at = n < 0 ? max(list.length + n, 0) : min(n, list.length);
  let j = 0;
  for (let i = 0; i <= list.length; i++) {
    if (i === at) for (let k = 0; k < items.length; k++) put(out, j++, items[k]);
    if (i === list.length) break;
    if (i >= at && i < at + count) continue;
    if (apply(hasOwn, undefined, [list, i])) put(out, j, list[i]);
    j++;
  }
  out.length = j;
  return out;
}
