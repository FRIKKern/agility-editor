// What word-workspace.js reads from its caller: the section, the options and the cursor, each object read once per
// call into a copy of its own data, through one WeakMap memo every argument of the call shares. A record copies onto
// a null prototype with its own enumerable data keys only, so a getter never runs and no prototype supplies a value.
// A list copies only when its own data `length` is a whole number from 0 to 2^32 - 1 and its own keys are exactly
// that many index keys below it plus `length`, each one data: a hole, a stray or symbol key, an accessor item or a
// lying length is refused before any item is described. A function (a callable proxy too) is refused before any trap
// can fire, a revoked or throwing proxy is refused, and so are a cycle and nesting past DEPTH. Every visit (a
// primitive, an undefined field and a memo hit included) and every own key listed spends one step of the call's own
// budget, and a copy reused from the memo still has its height held to DEPTH. Every built-in is taken at load.
import { OpRefused } from '../ops/place.js';

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const ownKeys = SavedReflect.ownKeys, describe = SavedReflect.getOwnPropertyDescriptor;
const hasOwn = SavedObject.hasOwn, isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How many keys and values one call may read before it is refused. */
export const STEPS = 1000000;
/** How deep the caller's data may nest before the call is refused. */
export const DEPTH = 256;
const MAX_LENGTH = 0xffffffff;

const TOO_MANY = 'the section and options need more than 1000000 read steps';
const TOO_DEEP = 'the section and options nest deeper than 256 levels';
const CYCLE = 'the section and options must not contain a cycle';
const PLAIN = 'must be plain data, not a function';
const UNREADABLE = 'must be readable own data';
const LIST = 'holds a list whose own keys and length disagree';

/** @typedef {{ __proto__: null, copy: unknown, height: number }} Copy */
/** @typedef {{ __proto__: null, steps: number, stop: object, memo: WeakMap<object, Copy | object> }} Call */

/** What a missing descriptor is, so an own `{ value: undefined }` stays one. */
const MISSING = SavedObject.freeze({ __proto__: null });

/** Defines `value` at `key` as plain data: no setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** A refusal named by `code`. @param {string} code @param {string} message */
const refuse = (code, message) => new OpRefused(code, message);

/** Spends `count` steps of the call's budget, or throws this call's own stop. @param {Call} call
 * @param {number} count */
function charge(call, count) {
  call.steps += count;
  if (call.steps > STEPS) throw call.stop;
}

/** An array index written the one way String writes it, else -1. @param {PropertyKey} key */
function indexKey(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && `${index}` === key ? index : -1;
}

/** One own descriptor, or MISSING; a trap's throw is the caller's refusal, the call's stop rethrown.
 * @param {Call} call @param {object} value @param {PropertyKey} key @param {string} code */
function entryOf(call, value, key, code) {
  try {
    const entry = apply(describe, undefined, [value, key]);
    return entry === undefined ? MISSING : entry;
  } catch (error) {
    if (error === call.stop) throw error;
    throw refuse(code, `${code} ${UNREADABLE}`);
  }
}

/** @param {PropertyDescriptor | object} entry @returns {entry is PropertyDescriptor} */
const isData = (entry) => entry !== MISSING && apply(hasOwn, undefined, [entry, 'value']);

/** A list's items by index, every key and the length checked before any item is described.
 * @param {Call} call @param {object} value @param {PropertyKey[]} keys @param {string} code @returns {unknown[]} */
function listOf(call, value, keys, code) {
  let at = -1;
  for (let i = 0; i < keys.length; i++) if (keys[i] === 'length') at = i;
  if (at < 0) throw refuse(code, `${code} ${LIST}`);
  const size = entryOf(call, value, 'length', code);
  const length = isData(size) ? size.value : -1;
  if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH
    || keys.length !== length + 1) throw refuse(code, `${code} ${LIST}`);
  for (let i = 0; i < keys.length; i++) {
    if (i === at) continue;
    const index = indexKey(keys[i]);
    if (index < 0 || index >= length) throw refuse(code, `${code} ${LIST}`);
  }
  /** @type {unknown[]} */ const items = [];
  for (let i = 0; i < keys.length; i++) {
    if (i === at) continue;
    const entry = entryOf(call, value, keys[i], code);
    if (!isData(entry)) throw refuse(code, `${code} ${LIST}`);
    put(items, indexKey(keys[i]), entry.value);
  }
  return items;
}

/** One object's own data, read once: a list's items, or a record's enumerable data keys and values.
 * @param {Call} call @param {object} value @param {string} code */
function ownOf(call, value, code) {
  /** @type {boolean} */ let list;
  /** @type {PropertyKey[]} */ let keys;
  try {
    list = apply(isArray, undefined, [value]);
    keys = apply(ownKeys, undefined, [value]);
  } catch (error) {
    if (error === call.stop) throw error;
    throw refuse(code, `${code} ${UNREADABLE}`);
  }
  charge(call, keys.length);
  if (list) return { __proto__: null, list: true, names: null, values: listOf(call, value, keys, code) };
  /** @type {string[]} */ const names = [];
  /** @type {unknown[]} */ const values = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key !== 'string') continue;
    const entry = entryOf(call, value, key, code);
    if (isData(entry) && entry.enumerable === true) {
      put(names, names.length, key);
      put(values, values.length, entry.value);
    }
  }
  return { __proto__: null, list: false, names, values };
}

/** A copy of `value` at `depth` with its height, each object read once per call. @param {Call} call
 * @param {unknown} value @param {number} depth @param {string} code @returns {Copy} */
function copyAt(call, value, depth, code) {
  charge(call, 1);
  if (depth > DEPTH) throw refuse('section', TOO_DEEP);
  if (typeof value === 'function') throw refuse(code, `${code} ${PLAIN}`);
  if (value === null || typeof value !== 'object') return { __proto__: null, copy: value, height: 0 };
  const known = apply(weakGet, call.memo, [value]);
  if (known === MISSING) throw refuse('section', CYCLE);
  if (known !== undefined) {
    const done = /** @type {Copy} */ (known);
    if (depth + done.height > DEPTH) throw refuse('section', TOO_DEEP);
    return done;
  }
  apply(weakSet, call.memo, [value, MISSING]);
  const own = ownOf(call, value, code), values = own.values;
  const copy = own.list ? [] : { __proto__: null };
  let height = 0;
  for (let i = 0; i < values.length; i++) {
    const child = copyAt(call, values[i], depth + 1, code);
    put(copy, own.names === null ? i : own.names[i], child.copy);
    if (child.height + 1 > height) height = child.height + 1;
  }
  /** @type {Copy} */ const done = { __proto__: null, copy, height };
  apply(weakSet, call.memo, [value, done]);
  return done;
}

/** A fresh call: its budget, its own stop and its memo. @returns {Call} */
function newCall() {
  return { __proto__: null, steps: 0, stop: { __proto__: null }, memo: construct(SavedWeakMap, []) };
}

/** The caller's value as own data, read in this call's memo; `code` names its refusals. A function section reads
 * as no section, so the flow refuses it as it always has, with no trap fired. @param {Call} call
 * @param {unknown} value @param {string} code */
export function copyOf(call, value, code) {
  if (code === 'section' && typeof value === 'function') return charge(call, 1), undefined;
  return copyAt(call, value, 0, code).copy;
}

/** Runs `body` with a fresh call; past the budget the call is refused as too large, never cut short.
 * @template T @param {(call: Call) => T} body @returns {T} */
export function withCall(body) {
  const call = newCall();
  try {
    return body(call);
  } catch (error) {
    if (error === call.stop) throw refuse('section', TOO_MANY);
    throw error;
  }
}
