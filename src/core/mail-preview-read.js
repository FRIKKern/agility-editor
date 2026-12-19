// What mail-preview.js reads from its caller: the section and the context, each object read once per call through
// one memo shared by both. A read lists an object's prototype, whether it is a list and its own keys once, then
// describes each key once; every later step of the mail preview reads the copy, never the caller's object, so a getter
// never runs and a proxy's traps fire once per object however often the copy is read. The copy keeps JSON data only,
// and refuses what the mail transform's own copy refuses, at the same path and with the same words: a getter or a
// hidden key, a Symbol key, a prototype that is not Object's or Array's, a list that is not dense, a cycle. A proxy
// that throws or is revoked is refused, never what it threw. The context keeps only its own data `doc` and `schema`.
// Every argument, every value a copy visits (a shared object once per path) and every own key count against
// MAX_STEPS; a copy deeper than MAX_DEPTH stops. Both are a MailTransformError that names the argument. Every
// built-in is taken at load.
import { refuse } from '../ops/mail-context.js';

const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys, protoOf = Reflect.getPrototypeOf;
const describe = Reflect.getOwnPropertyDescriptor, define = Reflect.defineProperty, hasOwn = Object.hasOwn;
const isArray = Array.isArray, isInteger = Number.isInteger, SavedWeakMap = WeakMap, SavedWeakSet = WeakSet;
const mapGet = WeakMap.prototype.get, mapSet = WeakMap.prototype.set, mapHas = WeakMap.prototype.has;
const setHas = WeakSet.prototype.has, setAdd = WeakSet.prototype.add, setDelete = WeakSet.prototype.delete;
const OBJECT = Object.prototype, ARRAY = Array.prototype;
export const MAX_STEPS = 100000;
export const MAX_DEPTH = 64;
const MAX_LENGTH = 0xffffffff;
const UNREADABLE = 'expected JSON data that can be read', HIDDEN = 'expected enumerable data properties';

/** One object's own data as read once: `bad` is the refusal a copy of it gets, else its keys and values in order;
 * `data` marks each key that is an enumerable data property, `plain` each that is a data property at all.
 * @typedef {{ __proto__?: null, bad: string | null, list: boolean, names: string[], values: unknown[],
 *   data: boolean[], plain: boolean[] }} Own */
/** @typedef {{ __proto__?: null, raw: WeakMap<object, Own>, active: WeakSet<object>, steps: number,
 *   stop: string | null, token: object }} Reads */

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true })]);
}

/** Stops the call: throws the call's own token, which only `readPreview` catches, by identity.
 * @param {Reads} reads @param {string} code @returns {never} */
function stop(reads, code) {
  reads.stop = code;
  throw reads.token;
}

/** Counts `count` visits or keys of the caller's. @param {Reads} reads @param {number} [count] */
function step(reads, count = 1) {
  reads.steps += count;
  if (reads.steps > MAX_STEPS) stop(reads, 'read-steps');
}

/** An own key's index when it is one written the way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && '' + index === key ? index : -1;
}

/** @param {string} bad @returns {Own} */
const refused = (bad) => ({ __proto__: null, bad, list: false, names: [], values: [], data: [], plain: [] });

/** A list's items by index. Every key is counted and checked to be `length` or an index below it, and `length` is
 * described and checked, before an item is described. @param {object} value @param {(string | symbol)[]} keys
 * @returns {Own} */
function listOf(value, keys) {
  for (let i = 0; i < keys.length; i += 1) if (typeof keys[i] !== 'string') return refused('expected string keys');
  const entry = apply(describe, undefined, [value, 'length']);
  const length = entry !== undefined && apply(hasOwn, undefined, [entry, 'value']) ? entry.value : undefined;
  if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH
    || keys.length !== length + 1) return refused('expected a dense list');
  const names = /** @type {string[]} */ (keys);
  for (let i = 0; i < names.length; i += 1) {
    if (names[i] !== 'length' && (indexOf(names[i]) < 0 || indexOf(names[i]) >= length)) {
      return refused('expected a dense list');
    }
  }
  /** @type {unknown[]} */ const values = [];
  for (let i = 0; i < names.length; i += 1) {
    if (names[i] === 'length') continue;
    const index = indexOf(names[i]), item = apply(describe, undefined, [value, names[i]]);
    if (item === undefined || item.enumerable !== true || !apply(hasOwn, undefined, [item, 'value'])) {
      return refused(HIDDEN);
    }
    if (index < length) put(values, index, item.value);
  }
  return { __proto__: null, bad: null, list: true, names: [], values, data: [], plain: [] };
}

/** One pass over an object: its prototype, whether it is a list and its own keys, each key counted before it is
 * described. A trap's throw or a revoked proxy is refused as unreadable. @param {Reads} reads @param {object} value
 * @returns {Own} */
function ownOf(reads, value) {
  try {
    const list = apply(isArray, undefined, [value]), proto = apply(protoOf, undefined, [value]);
    const keys = apply(ownKeys, undefined, [value]);
    step(reads, keys.length);
    const odd = list ? proto !== ARRAY : proto !== OBJECT && proto !== null;
    if (list) return odd ? refused('expected acyclic JSON data') : listOf(value, keys);
    // A record's keys are kept even when a copy refuses it: the context reads its own `doc` from every object.
    /** @type {Own} */ const own = { __proto__: null, bad: odd ? 'expected acyclic JSON data' : null, list: false,
      names: [], values: [], data: [], plain: [] };
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (typeof key !== 'string') {
        if (own.bad === null) own.bad = 'expected string keys';
        continue;
      }
      const entry = apply(describe, undefined, [value, key]);
      if (entry === undefined) continue;
      const plain = apply(hasOwn, undefined, [entry, 'value']);
      put(own.names, own.names.length, key);
      put(own.values, own.values.length, plain ? entry.value : undefined);
      put(own.data, own.data.length, plain && entry.enumerable === true);
      put(own.plain, own.plain.length, plain);
    }
    return own;
  } catch (error) {
    // Our own stop passes through; anything a caller's trap throws is refused as unreadable.
    if (error === reads.token) throw error;
    return refused(UNREADABLE);
  }
}

/** The object's own data, read at most once per call. @param {Reads} reads @param {object} value @returns {Own} */
function rawOf(reads, value) {
  if (apply(mapHas, reads.raw, [value])) return apply(mapGet, reads.raw, [value]);
  const own = ownOf(reads, value);
  apply(mapSet, reads.raw, [value, own]);
  return own;
}

/** A fresh copy of a value's JSON data. Every visit counts, and the depth is checked before anything else, so a
 * primitive deep down stops the call too. A value the copy refuses is a mail-data refusal at its path; every other
 * value (a function, a number that is not finite, undefined) is kept for the mail transform to refuse.
 * @param {Reads} reads @param {unknown} value @param {string} path @param {number} depth @returns {unknown} */
function copyOf(reads, value, path, depth) {
  step(reads);
  if (depth > MAX_DEPTH) stop(reads, 'read-depth');
  if (value === null || typeof value !== 'object') return value;
  if (apply(setHas, reads.active, [value])) return refuse('mail-data', path, 'expected acyclic JSON data');
  const own = rawOf(reads, value);
  if (own.bad !== null) return refuse('mail-data', path, own.bad);
  apply(setAdd, reads.active, [value]);
  const copy = own.list ? [] : {};
  for (let i = 0; i < own.values.length; i += 1) {
    const key = own.list ? '' + i : own.names[i];
    if (!own.list && !own.data[i]) refuse('mail-data', path, HIDDEN);
    put(copy, key, copyOf(reads, own.values[i], `${path}.${key}`, depth + 1));
  }
  apply(setDelete, reads.active, [value]);
  return copy;
}

/** The context's own data `doc` and `schema`, copied; null or no context stays as it is. A getter on either, or a
 * context that cannot be read, is refused at `context`. @param {Reads} reads @param {unknown} context */
function contextOf(reads, context) {
  step(reads);
  if (context === null || (typeof context !== 'object' && typeof context !== 'function')) return context;
  const own = rawOf(reads, context);
  if (own.bad === UNREADABLE) refuse('mail-data', 'context', 'expected a context that can be read');
  /** @type {{ __proto__?: null, doc?: unknown, schema?: unknown }} */ const copy = { __proto__: null };
  for (let i = 0; i < own.names.length; i += 1) {
    const key = own.names[i];
    if (key !== 'doc' && key !== 'schema') continue;
    if (!own.plain[i]) refuse('mail-data', 'context', 'expected doc and schema as data properties');
    if (own.values[i] !== undefined) put(copy, key, copyOf(reads, own.values[i], key, 1));
  }
  return copy;
}

/** A fresh per-call memo and budget, with a stop token of its own. @returns {Reads} */
function newReads() {
  return /** @type {Reads} */ (/** @type {unknown} */ ({ __proto__: null, raw: construct(SavedWeakMap, []),
    active: construct(SavedWeakSet, []), steps: 0, stop: null, token: { __proto__: null } }));
}

/** Own-data copies of the section and the context, read through one fresh memo. A read past MAX_STEPS or a copy
 * past MAX_DEPTH is a MailTransformError naming the argument it was reading; only this call's own token stops it.
 * @param {unknown} section @param {unknown} context
 * @returns {{ __proto__?: null, section: unknown, context: unknown }} */
export function readPreview(section, context) {
  const reads = newReads();
  let at = 'section';
  try {
    const ownSection = copyOf(reads, section, 'section', 0);
    at = 'context';
    return { __proto__: null, section: ownSection, context: contextOf(reads, context) };
  } catch (error) {
    if (error !== reads.token || reads.stop === null) throw error;
    return refuse(reads.stop, at, reads.stop === 'read-depth'
      ? `${at} nests deeper than ${MAX_DEPTH} levels` : `${at} takes more than ${MAX_STEPS} reads`);
  }
}
