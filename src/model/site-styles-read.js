// The one read of a site-style declaration: a plain JSON copy taken with built-ins saved at load, beside page code
// that may replace a Reflect, Object, Array or Number member, or plant a getter or setter on Object.prototype or
// Array.prototype. Each prototype, key list, list length and property is read once, by descriptor, so no accessor
// runs and a proxy cannot answer twice. A list's own keys must be exactly its indices and its length, so a proxy that
// says `length: 0` but holds index 0 is refused. A trap that throws ends the read, and what it threw is never touched.
const apply = Reflect.apply, construct = Reflect.construct, define = Reflect.defineProperty;
const ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor, protoOf = Reflect.getPrototypeOf;
const isArray = Array.isArray, hasOwn = Object.hasOwn, isSafeInteger = Number.isSafeInteger;
const isFinite = Number.isFinite, ArrayCtor = Array, OBJECT = Object.prototype, ARRAY = Array.prototype;

// The judge's cap on one list, checked before any entry is read.
export const MAX_LIST_LENGTH = 10_000;
export const UNREADABLE = 'cannot be read as JSON data';
// Where in a declaration a value sits: skins and each skin's pairs are the lists the cap holds.
const OTHER = 0, ROOT = 1, SKINS = 2, SKIN = 3, PAIRS = 4;

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}

/** Appends `value` to a list built here; an Array.prototype setter on the new index never runs.
 * @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);

/** The value at an own key of a record built here; a key it lacks is undefined, never Object.prototype's.
 * @param {unknown} record @param {string} key */
export const own = (record, key) => record !== null && typeof record === 'object'
  && apply(hasOwn, undefined, [record, key]) ? /** @type {Record<string, unknown>} */ (record)[key] : undefined;

/** Whether an own key of a record built here is present. @param {object} record @param {string} key */
export const has = (record, key) => apply(hasOwn, undefined, [record, key]);

/** Whether the value is a list, read once; a revoked proxy throws, and the read ends. @param {object} value */
export const listy = (value) => apply(isArray, undefined, [value]);
/** The value's prototype, read once. @param {object} value */
export const prototypeOf = (value) => apply(protoOf, undefined, [value]);
/** Whether a prototype is a record's: Object.prototype or none. @param {unknown} proto */
export const recordProto = (proto) => proto === OBJECT || proto === null;

/** @typedef {{ refusal: string, caps: { path: string, length: number }[], stack: unknown[] }} ReadState */

/** Notes the first refusal; the read goes on past it, so a list over the cap is still found. @param {ReadState} state
 * @param {string} path @param {string} message @returns {null} */
function refuse(state, path, message) {
  if (state.refusal === '') state.refusal = `${path}: ${message}`;
  return null;
}

/** Whether `value` is being read further up. @param {ReadState} state @param {unknown} value */
function reading(state, value) {
  for (let i = 0; i < state.stack.length; i++) if (state.stack[i] === value) return true;
  return false;
}

/** The record's keys in code-unit order, as `sort()` puts them. @param {string[]} keys */
function sorted(keys) {
  const out = /** @type {string[]} */ (apply(construct, undefined, [ArrayCtor, [keys.length]]));
  for (let i = 0; i < keys.length; i++) {
    let at = i;
    while (at > 0 && out[at - 1] > keys[i]) { put(out, at, out[at - 1]); at--; }
    put(out, at, keys[i]);
  }
  return out;
}

/** Where a value read at `key` of a value at `where` sits. @param {number} where @param {string} key */
const inside = (where, key) => where === ROOT && key === 'skins' ? SKINS : where === SKINS ? SKIN
  : where === SKIN && key === 'pairs' ? PAIRS : OTHER;

/**
 * The copy of an object whose list-ness and prototype are read and allowed: its keys once, then each key's descriptor
 * once. Throws only what a trap throws, or a RangeError for nesting deeper than the stack.
 * @param {object} value @param {boolean} list @param {string} path @param {number} where @param {number} index
 * @param {ReadState} state @param {boolean} capped @returns {unknown}
 */
export function copyBody(value, list, path, where, index, state, capped) {
  let length = 0;
  if (list) {
    const slot = apply(describe, undefined, [value, 'length']);
    length = slot !== undefined && apply(hasOwn, undefined, [slot, 'value']) ? slot.value : NaN;
    if (!apply(isSafeInteger, undefined, [length]) || length < 0) return refuse(state, path, 'expected a dense list');
    if (capped && (where === SKINS || where === PAIRS) && length > MAX_LIST_LENGTH) {
      append(state.caps, { path: where === SKINS ? 'skins' : `skins[${index}].pairs`, length });
      return construct(ArrayCtor, [0]);
    }
  }
  const keys = apply(ownKeys, undefined, [value]);
  const count = keys.length;
  for (let i = 0; i < count; i++) if (typeof keys[i] !== 'string') return refuse(state, path, 'expected string keys');
  if (list && count !== length + 1) return refuse(state, path, 'expected a dense list');
  let names = /** @type {string[]} */ (keys);
  if (list) {
    names = /** @type {string[]} */ (apply(construct, undefined, [ArrayCtor, [length]]));
    for (let i = 0; i < length; i++) put(names, i, `${i}`);
  } else names = sorted(names);
  const copy = list ? apply(construct, undefined, [ArrayCtor, [length]]) : {};
  append(state.stack, value);
  for (let i = 0; i < names.length; i++) {
    const key = names[i], slot = apply(describe, undefined, [value, key]);
    if (slot === undefined || slot.enumerable !== true || !apply(hasOwn, undefined, [slot, 'value'])) {
      refuse(state, path, 'expected enumerable data properties');
      continue;
    }
    put(copy, key, copyValue(slot.value, `${path}.${key}`, inside(where, key), list ? i : index, state, capped));
  }
  state.stack.length -= 1;
  return copy;
}

/** A copy of one JSON value, or null where it is not one (and the first such is noted). @param {unknown} value
 * @param {string} path @param {number} where @param {number} index @param {ReadState} state @param {boolean} capped
 * @returns {unknown} */
function copyValue(value, path, where, index, state, capped) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && apply(isFinite, undefined, [value])) return value === 0 ? 0 : value;
  if (typeof value !== 'object') return refuse(state, path, 'expected acyclic JSON data');
  const list = listy(value), proto = prototypeOf(value);
  if ((list ? proto !== ARRAY : !recordProto(proto)) || reading(state, value)) {
    return refuse(state, path, 'expected acyclic JSON data');
  }
  return copyBody(value, list, path, where, index, state, capped);
}

/**
 * Reads a record whose list-ness and prototype the caller read and allowed. `capped` holds skins and pairs lists to
 * the cap, unread past their length. Throws only what a trap throws, or a RangeError for nesting too deep.
 * @param {object} record @param {boolean} capped
 * @returns {{ data: unknown, refusal: string, caps: { path: string, length: number }[] }}
 */
export function readDeclaration(record, capped) {
  /** @type {ReadState} */ const state = { refusal: '', caps: [], stack: [] };
  const data = copyBody(record, false, 'site', ROOT, 0, state, capped);
  return { data, refusal: state.refusal, caps: state.caps };
}

/** The section's siteStyles slot, read once: none when it declares none, and `readable: false` for a section a trap
 * makes unreadable or a slot that is an accessor. @param {unknown} section
 * @returns {{ declared: boolean, readable: boolean, value: unknown }} */
export function slotOf(section) {
  if (section === null || typeof section !== 'object') return { declared: false, readable: true, value: undefined };
  try {
    if (listy(section) || !recordProto(prototypeOf(section))) return { declared: false, readable: true, value: null };
    const slot = apply(describe, undefined, [section, 'siteStyles']);
    if (slot === undefined) return { declared: false, readable: true, value: undefined };
    return has(slot, 'value') ? { declared: true, readable: true, value: slot.value }
      : { declared: true, readable: false, value: undefined };
  } catch {
    return { declared: false, readable: false, value: undefined };
  }
}
