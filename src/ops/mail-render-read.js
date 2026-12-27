// What renderMailHtml reads from its caller: the mail nodes and the options, as own data, once per call. Every object
// is described once through one memo the call's arguments share: one key list and one descriptor per key, so no
// getter, setter, trap-supplied prototype or planted Array.prototype index decides a value. Records are copied with
// no prototype and lists as exact lists. A function, an accessor, a key with no descriptor, a list whose keys are not
// exactly its indexes and `length`, a cycle, content past MAX_DEPTH levels and a call past MAX_VISITS steps are
// unreadable: one refusal, never a hang, a stack overflow or what a trap threw. Built-ins are taken at load.

import { refuse } from './mail-text.js';

export { fieldsOf, once, spreadOf } from './mail-render-lists.js';
export { escapeText, MailRenderRefusal, optionalParagraph, paragraph, plain, refuse } from './mail-text.js';

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, OBJECT = GLOBAL.Object;
const apply = REFLECT.apply, construct = REFLECT.construct, ownKeys = REFLECT.ownKeys;
const describe = REFLECT.getOwnPropertyDescriptor, define = REFLECT.defineProperty, freeze = OBJECT.freeze;
const hasOwn = OBJECT.hasOwn, isArray = GLOBAL.Array.isArray, isInteger = GLOBAL.Number.isInteger;
const isPrototypeOf = OBJECT.prototype.isPrototypeOf, exec = GLOBAL.RegExp.prototype.exec;
const charCodeAt = GLOBAL.String.prototype.charCodeAt, startsWith = GLOBAL.String.prototype.startsWith;
const toWellFormed = GLOBAL.String.prototype.toWellFormed, push = GLOBAL.Array.prototype.push;
const SavedWeakMap = GLOBAL.WeakMap, weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
export const SavedTypeError = GLOBAL.TypeError;

export const MAX_DEPTH = 256;
export const MAX_VISITS = 1 << 20;
/** What a record's own key holds when it has none, apart from an own `undefined`. */
export const MISSING = freeze({ __proto__: null });
const FAILED = freeze({ __proto__: null }), ACTIVE = freeze({ __proto__: null }), NONE = freeze({ __proto__: null });

export { apply, isInteger };
/** @param {object} target @param {PropertyKey} key @param {unknown} value @param {boolean} [enumerable] */
export function put(target, key, value, enumerable = true) {
  const entry = { __proto__: null, value, writable: true, enumerable, configurable: true };
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}
/** @template T @param {T[]} list @param {T} value */
export const append = (list, value) => put(list, list.length, value);
/** A record built here: an object that is no list. @param {unknown} v @returns {v is Record<string, unknown>} */
export const isRecord = (v) => v !== null && typeof v === 'object' && !apply(isArray, undefined, [v]);
/** @param {unknown} v @returns {v is unknown[]} */
export const isList = (v) => v !== null && typeof v === 'object' && apply(isArray, undefined, [v]);
/** @param {RegExp} pattern @param {string} text */
export const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;
/** @param {string} text @param {string} start */
export const opens = (text, start) => apply(startsWith, text, [start]);
/** @param {string} text */
export const wellFormed = (text) => apply(toWellFormed, text, []);
/** @param {Function} type @param {unknown} value */
export const isA = (type, value) => apply(isPrototypeOf, type.prototype, [value]);
/** A copied record's own key, MISSING when it has none. @param {Record<string, unknown>} record @param {string} key */
export const own = (record, key) => apply(hasOwn, undefined, [record, key]) ? record[key] : MISSING;
/** How many enumerable keys a copied record has. @param {Record<string, unknown>} record */
export function keyCount(record) {
  const keys = apply(ownKeys, undefined, [record]);
  let count = 0;
  for (let i = 0; i < keys.length; i++) if (apply(describe, undefined, [record, keys[i]]).enumerable) count++;
  return count;
}
/** Appends to the caller's sink: a list by the saved push, anything else by its own `push`, as before.
 * @param {unknown} sink @param {unknown} entry */
export function report(sink, entry) {
  if (isList(sink)) apply(push, sink, [entry]);
  else if (sink != null) /** @type {{ push(e: unknown): void }} */ (sink).push(entry);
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

/** @typedef {{ value: unknown, height: number }} Kid */
/** @param {unknown} value @param {number} height */
const kid = (value, height) => /** @type {Kid} */ ({ __proto__: null, value, height });

/** @typedef {{ list: boolean, keys: string[], values: unknown[], shown: boolean[], length: number,
 *   copy: unknown, height: number }} Entry */

/** A reader for one call. `copy` gives a value's plain copy and `record` an object's own values uncopied; both
 * throw the call's own `stop` for anything unreadable. */
export function mailReader() {
  const memo = construct(SavedWeakMap, []);
  const budget = { __proto__: null, visits: 0, stop: freeze({ __proto__: null }) };
  /** @param {number} steps */
  const charge = (steps) => {
    budget.visits += steps;
    if (budget.visits > MAX_VISITS) throw budget.stop;
  };

  /** One pass over an object's own keys, each described once. @param {object} value @returns {Entry} */
  const describeOnce = (value) => {
    const list = apply(isArray, undefined, [value]), keys = apply(ownKeys, undefined, [value]);
    charge(keys.length);
    const entry = /** @type {Entry} */ ({ __proto__: null, list, keys: [], values: [], shown: [], length: -1,
      copy: NONE, height: 0 });
    if (list) {
      const size = apply(describe, undefined, [value, 'length']);
      if (size === undefined || !apply(hasOwn, undefined, [size, 'value'])) throw budget.stop;
      const length = size.value;
      if (!isInteger(length) || length < 0 || length > 0xffffffff || keys.length !== length + 1) throw budget.stop;
      let named = 0;
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (typeof key !== 'string') throw budget.stop;
        if (key === 'length') named++;
        else if (indexOf(key) < 0 || indexOf(key) >= length) throw budget.stop;
      }
      if (named !== 1) throw budget.stop;
      entry.length = length;
    }
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string' || (list && key === 'length')) continue;
      const slot = apply(describe, undefined, [value, key]);
      if (slot === undefined || !apply(hasOwn, undefined, [slot, 'value'])) throw budget.stop;
      put(entry.keys, entry.keys.length, list ? indexOf(key) : key);
      put(entry.values, entry.values.length, slot.value);
      put(entry.shown, entry.shown.length, slot.enumerable === true);
    }
    return entry;
  };

  /** @param {unknown} value @returns {Entry} */
  const read = (value) => {
    if (typeof value === 'function' || value === null || typeof value !== 'object') throw budget.stop;
    const known = apply(weakGet, memo, [value]);
    if (known === FAILED) throw budget.stop;
    if (known !== undefined) return known;
    try {
      const entry = describeOnce(value);
      apply(weakSet, memo, [value, entry]);
      return entry;
    } catch {
      apply(weakSet, memo, [value, FAILED]);
      throw budget.stop;
    }
  };

  /** @param {unknown} value @param {number} depth @returns {{ value: unknown, height: number }} */
  const copyAt = (value, depth) => {
    charge(1);
    if (depth > MAX_DEPTH || typeof value === 'function') throw budget.stop;
    if (value === null || typeof value !== 'object') return kid(value, 0);
    const entry = read(value);
    if (entry.copy === ACTIVE || entry.copy === FAILED) throw budget.stop;
    if (entry.copy !== NONE) {
      if (depth + entry.height > MAX_DEPTH) throw budget.stop;
      return kid(entry.copy, entry.height);
    }
    entry.copy = ACTIVE;
    /** @type {Record<string, unknown> | unknown[]} */ const out = entry.list ? [] : { __proto__: null };
    let height = 0;
    try {
      for (let i = 0; i < entry.values.length; i++) {
        const kid = copyAt(entry.values[i], depth + 1);
        if (kid.height + 1 > height) height = kid.height + 1;
        put(out, entry.keys[i], kid.value, entry.shown[i]);
      }
    } catch {
      entry.copy = FAILED;
      throw budget.stop;
    }
    entry.copy = out;
    entry.height = height;
    return kid(out, height);
  };

  /** An object's own values by key, uncopied, as a record with no prototype. @param {unknown} value */
  const record = (value) => {
    charge(1);
    const entry = read(value);
    /** @type {Record<string, unknown>} */ const out = { __proto__: null };
    for (let i = 0; i < entry.values.length; i++) put(out, entry.keys[i], entry.values[i]);
    return out;
  };
  /** @param {unknown} value */
  const copy = (value) => copyAt(value, 0).value;
  return { __proto__: null, copy, record, stop: budget.stop };
}

/** The call's nodes, copied, and its options: `fallbacks` the caller's own sink, every other option copied. A
 * non-list is no nodes; anything the reader cannot read is the one refusal `mail-unreadable`.
 * @param {unknown} mailNodes @param {unknown} opts */
export function readCall(mailNodes, opts) {
  const reader = mailReader();
  /** @template T @param {() => T} read @returns {T} */
  const readOr = (read) => {
    try {
      return read();
    } catch (error) {
      if (error === reader.stop) refuse('mail-unreadable', 'mail nodes and options must be plain readable data');
      throw error;
    }
  };
  const nodes = /** @type {import('./mail-render.js').MailNode[] | undefined} */ (readOr(() => {
    let list = false;
    try { list = isList(mailNodes); } catch { throw reader.stop; }
    return list ? reader.copy(mailNodes) : undefined;
  }));
  if (!nodes || !nodes.length) refuse('mail-empty', 'expected at least one mail node');
  if (opts === null) throw new SavedTypeError('mail options must be an object or undefined');
  const given = typeof opts === 'object' || typeof opts === 'function' ? readOr(() => reader.record(opts))
    : /** @type {Record<string, unknown>} */ ({ __proto__: null });
  /** @param {string} key */
  const option = (key) => {
    const value = own(given, key);
    return value === MISSING ? undefined : readOr(() => reader.copy(value));
  };
  const sink = own(given, 'fallbacks'), section = option('sectionId');
  // A callable sink is refused before a trap could run; only a string names the section a link may point at.
  if (typeof sink === 'function') refuse('mail-unreadable', 'mail nodes and options must be plain readable data');
  return { __proto__: null, nodes, fallbacks: sink === MISSING ? undefined : sink,
    sectionIdOption: typeof section === 'string' ? section : undefined, degrade: option('degradeAnchors'),
    pageUrl: option('pageUrl'),
    expectedSpec: /** @type {import('./mail-markup.js').MailSpec | undefined} */ (option('expectedSpec')),
    bands: /** @type {import('./mail-columns.js').MailBand[] | undefined} */ (option('bands')) };
}
/** A TypeError with `fields` as its own data. @param {string} message @param {Record<string, unknown>} fields */
export function refusal(message, fields) {
  const error = new SavedTypeError(message);
  const keys = ['code', 'finding', 'findings'];
  for (let i = 0; i < keys.length; i++) {
    if (apply(hasOwn, undefined, [fields, keys[i]])) put(error, keys[i], fields[keys[i]]);
  }
  return error;
}
