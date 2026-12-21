// What field-create.js reads from its caller, each object read once per call through one WeakMap memo every argument
// of the call shares: its prototype, its own keys and a null-prototype copy of each own descriptor, so no getter runs
// and no prototype supplies a value. A read that fails is kept in the memo too, and met again it fails the same way.
// A list reads only when its own data `length` is a whole number from 0 to 2^32 - 1 and its own keys are exactly that
// many index keys below it plus `length`, each one data: a hole, a stray or symbol key, an accessor item or a lying
// length is refused before any item is described. A function (a callable proxy too) is refused, never read.
// Every visit (a primitive, an undefined slot and a memo hit included) and every own key listed spends one step of the
// call's own budget, and nesting past DEPTH is refused, a copy reused from the memo included. Built-ins taken at load.
import { OpRefused } from './place.js';

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const ownKeys = SavedReflect.ownKeys, describe = SavedReflect.getOwnPropertyDescriptor;
const protoOf = SavedReflect.getPrototypeOf, hasOwn = SavedObject.hasOwn, freeze = SavedObject.freeze;
const isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set, weakHas = SavedWeakMap.prototype.has;

/** How many keys and values one call may read before it is refused. */
export const STEPS = 1000000;
/** How deep the caller's data may nest before the call is refused. */
export const DEPTH = 256;
const MAX_LENGTH = 0xffffffff;
const FIELDS = ['value', 'get', 'set', 'writable', 'enumerable', 'configurable'];

const TOO_MANY = 'the state and options need more than 1000000 read steps';
const TOO_DEEP = 'the state and options nest deeper than 256 levels';
const UNREADABLE = 'must be readable own data';
const LIST = 'holds a list whose own keys and length disagree';

/** @typedef {{ __proto__: null, value?: unknown, get?: unknown, set?: unknown, writable?: boolean,
 *   enumerable?: boolean, configurable?: boolean }} Entry */
/** @typedef {{ __proto__: null, copy: unknown, height: number }} Copy */
/** @typedef {{ __proto__: null, error: OpRefused | null, list: boolean, proto: object | null, keys: PropertyKey[],
 *   entries: Entry[], items: unknown[], own: Record<string, Entry>, copy: Copy | null, busy: boolean }} Read */
/** @typedef {{ __proto__: null, steps: number, stop: object, memo: WeakMap<object, Read> }} Call */

/** What a missing descriptor is, so an own `{ value: undefined }` stays one. */
export const MISSING = /** @type {Entry} */ (freeze({ __proto__: null }));
/** The prototype each copy's source had, keyed by the copy. */
const PROTOS = construct(SavedWeakMap, []);

/** Defines `value` at `key` as data: no setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value @param {boolean} [enumerable] */
export function put(target, key, value, enumerable = true) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable, configurable: true }]);
}

/** A refusal named by `code`. @param {string} code @param {string} message */
export const refuse = (code, message) => new OpRefused(code, message);

/** Spends `count` steps of the call's budget, or throws this call's own stop. @param {Call} call
 * @param {number} count */
function charge(call, count) {
  call.steps += count;
  if (call.steps > STEPS) throw call.stop;
}

/** Spends one step on a visit, then holds the depth, before anything about the value is looked at.
 * @param {Call} call @param {number} depth */
export function visit(call, depth) {
  charge(call, 1);
  if (depth > DEPTH) throw refuse('field-state', TOO_DEEP);
}

/** @param {Entry} entry */
export const isData = (entry) => entry !== MISSING && apply(hasOwn, undefined, [entry, 'value']);

/** The prototype a value or one of this module's copies came with. @param {object} value */
export function protoTag(value) {
  return apply(weakHas, PROTOS, [value]) ? apply(weakGet, PROTOS, [value]) : apply(protoOf, undefined, [value]);
}

/** An array index written the one way String writes it, else -1. @param {PropertyKey} key */
function indexKey(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && `${index}` === key ? index : -1;
}

/** One own descriptor copied onto a null prototype, or MISSING. @param {object} value @param {PropertyKey} key
 * @param {string} code @returns {Entry} */
function entryOf(value, key, code) {
  /** @type {PropertyDescriptor | undefined} */ let found;
  try {
    found = apply(describe, undefined, [value, key]);
  } catch {
    throw refuse(code, `${code} ${UNREADABLE}`);
  }
  if (found === undefined) return MISSING;
  /** @type {Entry} */ const entry = { __proto__: null };
  for (let i = 0; i < FIELDS.length; i++) if (apply(hasOwn, undefined, [found, FIELDS[i]])) {
    put(entry, FIELDS[i], /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (found))[FIELDS[i]]);
  }
  return entry;
}

/** A list's items by index, every key and the length checked before any item is described.
 * @param {Read} read @param {object} value @param {string} code */
function fillList(read, value, code) {
  const keys = read.keys;
  let at = -1;
  for (let i = 0; i < keys.length; i++) if (keys[i] === 'length') at = i;
  if (at < 0) throw refuse(code, `${code} ${LIST}`);
  for (let i = 0; i < keys.length; i++) if (i !== at && indexKey(keys[i]) < 0) throw refuse(code, `${code} ${LIST}`);
  const size = entryOf(value, 'length', code);
  const length = isData(size) ? size.value : -1;
  if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH
    || keys.length !== length + 1) throw refuse(code, `${code} ${LIST}`);
  for (let i = 0; i < keys.length; i++)
    if (i !== at && indexKey(keys[i]) >= length) throw refuse(code, `${code} ${LIST}`);
  for (let i = 0; i < keys.length; i++) {
    if (i === at) continue;
    const entry = entryOf(value, keys[i], code);
    if (!isData(entry)) throw refuse(code, `${code} ${LIST}`);
    put(read.items, indexKey(keys[i]), entry.value);
  }
}

/** @param {Call} call @param {Read} read @param {object} value @param {string} code */
function fill(call, read, value, code) {
  try {
    read.list = apply(isArray, undefined, [value]);
    read.proto = apply(protoOf, undefined, [value]);
    read.keys = apply(ownKeys, undefined, [value]);
  } catch {
    throw refuse(code, `${code} ${UNREADABLE}`);
  }
  charge(call, read.keys.length);
  if (read.list) return fillList(read, value, code);
  for (let i = 0; i < read.keys.length; i++) {
    const key = read.keys[i], entry = entryOf(value, key, code);
    put(read.entries, i, entry);
    if (typeof key === 'string') put(read.own, key, entry);
  }
}

/** One object read once per call; a failed read fails again, the same way, when it is met again.
 * @param {Call} call @param {object} value @param {string} code @returns {Read} */
export function readOf(call, value, code) {
  const known = apply(weakGet, call.memo, [value]);
  if (known !== undefined) {
    if (known.error) throw known.error;
    return known;
  }
  /** @type {Read} */ const read = { __proto__: null, error: null, list: false, proto: null, keys: [], entries: [],
    items: [], own: { __proto__: null }, copy: null, busy: false };
  apply(weakSet, call.memo, [value, read]);
  try {
    fill(call, read, value, code);
  } catch (error) {
    if (error === call.stop) throw error;
    read.error = /** @type {OpRefused} */ (error);
    throw error;
  }
  return read;
}

/** The own data value at a string key, or undefined; an accessor supplies nothing. @param {Read} read
 * @param {string} key */
export function valueAt(read, key) {
  const entry = apply(hasOwn, undefined, [read.own, key]) ? read.own[key] : MISSING;
  return isData(entry) ? entry.value : undefined;
}

/** A null-prototype copy of `value` at `depth`, its own string data keys only, with its height. A function (a
 * callable proxy too) and an accessor are refused as `accessor` names before any trap fires; a cycle by `code`.
 * @param {Call} call @param {unknown} value @param {number} depth @param {string} code @param {string} accessor
 * @returns {Copy} */
export function copyOf(call, value, depth, code, accessor) {
  visit(call, depth);
  if (typeof value === 'function') throw refuse(accessor, `${accessor} must be plain data, not a function`);
  if (value === null || typeof value !== 'object') return { __proto__: null, copy: value, height: 0 };
  const read = readOf(call, value, code);
  if (read.busy) throw refuse(code, `${code} must not contain a cycle`);
  if (read.copy) {
    if (depth + read.copy.height > DEPTH) throw refuse('field-state', TOO_DEEP);
    return read.copy;
  }
  read.busy = true;
  const copy = read.list ? [] : { __proto__: null };
  let height = 0;
  const count = read.list ? read.items.length : read.keys.length;
  for (let i = 0; i < count; i++) {
    const key = read.list ? i : read.keys[i], entry = read.list ? MISSING : read.entries[i];
    if (!read.list && (typeof key !== 'string' || entry === MISSING)) continue;
    if (!read.list && !isData(entry)) throw refuse(accessor, `${accessor} must not hold an accessor`);
    const child = copyOf(call, read.list ? read.items[i] : entry.value, depth + 1, code, accessor);
    put(copy, key, child.copy, read.list || entry.enumerable === true);
    if (child.height + 1 > height) height = child.height + 1;
  }
  apply(weakSet, PROTOS, [copy, read.proto]);
  read.busy = false;
  read.copy = { __proto__: null, copy, height };
  return read.copy;
}

/** Runs `body` with a fresh call: its budget, its own stop and its memo; past the budget the call is refused as too
 * large, never cut short. @template T @param {(call: Call) => T} body @returns {T} */
export function withCall(body) {
  /** @type {Call} */
  const call = { __proto__: null, steps: 0, stop: { __proto__: null }, memo: construct(SavedWeakMap, []) };
  try {
    return body(call);
  } catch (error) {
    if (error === call.stop) throw refuse('field-state', TOO_MANY);
    throw error;
  }
}
