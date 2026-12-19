// The one read of what field-live-sync.js is handed: the binding state, its section, blocks, schema and document,
// the edit, its options and the history. It runs beside page code that may replace a Reflect, Object, Array, Number
// or WeakMap member, or plant a getter or key on Object.prototype or Array.prototype, so every built-in it uses is
// taken here, at load, and called through the saved Reflect.apply. Within one call each object is read once, through
// one memo shared by every argument: its prototype, whether it is a list and its own keys, then each key's
// descriptor, once; an object a trap made unreadable stays unreadable for the call. No getter runs, no prototype
// supplies a value and a proxy cannot answer twice. Every visit, a primitive, a missing field and a repeat too, and
// every own key counts against the call's own budget, so a wide, deep or shared input is refused, never walked
// without end. A list is held to its own length and index keys before any item is described, and a callable value
// is refused before any trap runs.
import { OpRefused } from '../ops/place.js';

const apply = Reflect.apply, construct = Reflect.construct, define = Reflect.defineProperty;
const ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor, protoOf = Reflect.getPrototypeOf;
const isArray = Array.isArray, hasOwn = Object.hasOwn, freeze = Object.freeze, isInteger = Number.isInteger;
const SavedWeakMap = WeakMap, memoGet = WeakMap.prototype.get, memoSet = WeakMap.prototype.set;
const SavedTypeError = TypeError, Refused = OpRefused;
const MAX_LENGTH = 0xffffffff;
export const MAX_DEPTH = 64, MAX_STEPS = 0x40000;
// What a key with no own descriptor reads as, apart from an own `{ value: undefined }`.
export const MISSING = freeze({ __proto__: null });
// What an object a trap made unreadable is memoized as.
const BROKEN = freeze({ __proto__: null });

/** One object read once: its prototype, whether it is a list, its own keys, each descriptor once asked (MISSING
 * where none), the list's checked length (-1 before), and how deep the reads below it went.
 * @typedef {{ __proto__?: null, proto: object | null, list: boolean, keys: PropertyKey[],
 *   slots: Record<PropertyKey, unknown>, length: number, height: number }} Raw */
/** One call: what it read, its visits and the value only its own budget throws.
 * @typedef {{ __proto__?: null, memo: WeakMap<object, Raw | typeof BROKEN>, steps: number, stop: object }} Call */

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}

/** Refuses the call's input as data. @param {string} message @returns {never} */
export function refuse(message) {
  throw construct(Refused, ['field-data', message]);
}

/** A TypeError, as destructuring a missing value throws. @param {string} message @returns {never} */
export function typeError(message) {
  throw construct(SavedTypeError, [message]);
}

/** A fresh call. @returns {Call} */
export function newCall() {
  return { __proto__: null, memo: construct(SavedWeakMap, []), steps: 0, stop: { __proto__: null } };
}

/** Runs `read` with `call`; past the budget the call is refused, never cut short; only its own stop is caught.
 * @template T @param {Call} call @param {() => T} read @returns {T} */
export function within(call, read) {
  try {
    return read();
  } catch (error) {
    if (error === call.stop) return refuse('the field data is too large to read');
    throw error;
  }
}

/** Counts one visit at `depth`, then holds the depth cap. @param {Call} call @param {number} depth */
export function touch(call, depth) {
  call.steps += 1;
  if (call.steps > MAX_STEPS) throw call.stop;
  if (depth > MAX_DEPTH) refuse('the field data is nested too deeply');
}

/** Counts one visit of `value` at `depth`; a callable value is refused before any trap, and an object is read once
 * per call, its keys counted at every visit. Null for a primitive.
 * @param {Call} call @param {unknown} value @param {number} depth @returns {Raw | null} */
export function visit(call, value, depth) {
  touch(call, depth);
  if (typeof value === 'function') refuse('expected data, not a function');
  return value === null || typeof value !== 'object' ? null : read(call, value, depth);
}

/** An object read once per call, its keys counted at every visit and the depth below it held to the cap; the
 * caller has counted the visit itself. @param {Call} call @param {object} value @param {number} depth
 * @returns {Raw} */
export function read(call, value, depth) {
  /** @type {Raw | typeof BROKEN | undefined} */ let entry = apply(memoGet, call.memo, [value]);
  if (entry === undefined) {
    entry = BROKEN;
    try {
      const proto = apply(protoOf, undefined, [value]), list = apply(isArray, undefined, [value]);
      const keys = apply(ownKeys, undefined, [value]);
      entry = { __proto__: null, proto, list, keys, slots: { __proto__: null }, length: -1,
        height: 0 };
    } catch { /* unreadable: memoized, then refused below */ }
    apply(memoSet, call.memo, [value, entry]);
  }
  if (entry === BROKEN) return refuse('the field data cannot be read');
  const raw = /** @type {Raw} */ (entry);
  call.steps += raw.keys.length;
  if (call.steps > MAX_STEPS) throw call.stop;
  if (depth + raw.height > MAX_DEPTH) refuse('the field data is nested too deeply');
  return raw;
}

/** Notes that reads went `below` levels under `entry`. @param {Raw} entry @param {number} below */
export function grow(entry, below) {
  if (below > entry.height) entry.height = below;
}

/** The height already read below `value`, 0 for a primitive or an object not yet read. @param {Call} call
 * @param {unknown} value */
export function heightOf(call, value) {
  if (value === null || typeof value !== 'object') return 0;
  const entry = apply(memoGet, call.memo, [value]);
  return entry === undefined || entry === BROKEN ? 0 : entry.height;
}

/** The descriptor of `key`, read once per call and copied with no prototype, or MISSING.
 * @param {object} value @param {Raw} entry @param {PropertyKey} key @returns {unknown} */
export function slot(value, entry, key) {
  if (!apply(hasOwn, undefined, [entry.slots, key])) {
    /** @type {PropertyDescriptor | undefined} */ let found;
    try {
      found = apply(describe, undefined, [value, key]);
    } catch {
      put(entry.slots, key, BROKEN);
    }
    if (!apply(hasOwn, undefined, [entry.slots, key])) {
      put(entry.slots, key, found === undefined ? MISSING : copyDescriptor(found));
    }
  }
  if (entry.slots[key] === BROKEN) return refuse('the field data cannot be read');
  return entry.slots[key];
}

/** A descriptor's own fields with no prototype, so a key planted on Object.prototype never becomes one.
 * @param {PropertyDescriptor} found @returns {PropertyDescriptor} */
export function copyDescriptor(found) {
  /** @type {PropertyDescriptor} */ const out = /** @type {PropertyDescriptor} */ ({ __proto__: null });
  const FIELDS = ['value', 'writable', 'get', 'set', 'enumerable', 'configurable'];
  for (let i = 0; i < FIELDS.length; i++) {
    if (apply(hasOwn, undefined, [found, FIELDS[i]])) put(out, FIELDS[i], found[FIELDS[i]]);
  }
  return out;
}

/** Whether a descriptor read here holds data. @param {unknown} found */
export const isData = (found) => found !== MISSING && apply(hasOwn, undefined, [found, 'value']);

/** The own data at a key the object lists: refused where a listed key has no descriptor or is an accessor.
 * @param {object} value @param {Raw} entry @param {PropertyKey} key */
export function dataAt(value, entry, key) {
  const found = slot(value, entry, key);
  if (found === MISSING) return refuse('a listed key has no descriptor');
  if (!isData(found)) return refuse('expected data properties, not accessors');
  return /** @type {PropertyDescriptor} */ (found).value;
}

/** Whether the object lists `key` as its own. @param {Raw} entry @param {PropertyKey} key */
export function lists(entry, key) {
  for (let i = 0; i < entry.keys.length; i++) if (entry.keys[i] === key) return true;
  return false;
}

/** The own data at `key`, or MISSING when the object does not list it. @param {object} value @param {Raw} entry
 * @param {PropertyKey} key @returns {unknown} */
export const field = (value, entry, key) => lists(entry, key) ? dataAt(value, entry, key) : MISSING;

/** An array index written the one way String writes it, or -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && `${index}` === key ? index : -1;
}

/** A list's own length, once every own key is `length` or an index below it, and each index is there; checked once.
 * @param {object} value @param {Raw} entry */
export function exactLength(value, entry) {
  if (entry.length >= 0) return entry.length;
  let named = 0;
  for (let i = 0; i < entry.keys.length; i++) {
    if (entry.keys[i] === 'length') named++;
    else if (indexOf(entry.keys[i]) < 0) refuse('expected a dense list');
  }
  const length = named === 1 ? dataAt(value, entry, 'length') : -1;
  if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH
    || entry.keys.length !== length + 1) refuse('expected a dense list');
  for (let i = 0; i < entry.keys.length; i++) {
    if (entry.keys[i] !== 'length' && indexOf(entry.keys[i]) >= /** @type {number} */ (length)) {
      refuse('expected a dense list');
    }
  }
  entry.length = /** @type {number} */ (length);
  return entry.length;
}

/** The enumerable own string keys, in order, as Object.keys gives them. @param {object} value @param {Raw} entry */
export function enumerableKeys(value, entry) {
  /** @type {string[]} */ const out = [];
  for (let i = 0; i < entry.keys.length; i++) {
    const key = entry.keys[i];
    if (typeof key !== 'string') continue;
    const found = slot(value, entry, key);
    if (found === MISSING) refuse('a listed key has no descriptor');
    if (/** @type {PropertyDescriptor} */ (found).enumerable === true) put(out, out.length, key);
  }
  return out;
}
