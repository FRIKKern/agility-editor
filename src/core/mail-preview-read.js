// What mail-preview.js reads from its caller: the section and the context, each object read once per call through
// one memo shared by both; every later step reads the copy, never the caller's object, so a getter never runs and a
// proxy's traps fire once per object however often the copy is read. The copy keeps JSON data only and refuses what
// the mail transform's own copy (copyData) refuses, in its order, at its path and in its words: a prototype that is
// not Object's or Array's or a cycle, then a Symbol key, then a list whose `length` is not its key count, then, key
// by key (a record's sorted, a list's indexes in order), a key that is not enumerable data, each value copied before
// the next key is described. A read stops at the first refusal, so no key after it is described. A proxy that throws
// or is revoked is refused at the argument it sits in, never what it threw. Of the context, only its own data `doc`
// and `schema` are described, each once, as the transform reads them. Every argument, every value a copy visits (a
// shared object once per path) and every own key count against MAX_STEPS; a copy deeper than MAX_DEPTH stops. Both
// are a MailTransformError naming the argument. Every built-in is taken at load.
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

/** One object's own data, read once and key by key. `bad` is the refusal a copy gets before a key is read; else
 * `count` keys are visited in order (a record's sorted `names`, a list's indexes), and `values` holds those described
 * so far. `end` is the key a copy refuses at (as `why`), or -1 while none has been.
 * @typedef {{ __proto__?: null, bad: string | null, list: boolean, target: object | null, names: string[],
 *   count: number, values: unknown[], end: number, why: string }} Own */
/** @typedef {{ __proto__?: null, raw: WeakMap<object, Own>, active: WeakSet<object>, steps: number,
 *   stop: string | null, token: object, root: string }} Reads */

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true })]);
}

/** Stops the call with its own token, which only `readPreview` catches. @param {Reads} reads @param {string} code
 * @returns {never} */
function stop(reads, code) {
  reads.stop = code;
  throw reads.token;
}

/** Counts `count` visits or keys of the caller's. @param {Reads} reads @param {number} [count] */
function step(reads, count = 1) {
  reads.steps += count;
  if (reads.steps > MAX_STEPS) stop(reads, 'read-steps');
}

/** The keys sorted by code unit, as Array.prototype.sort sorts strings: a merge, with no built-in.
 * @param {string[]} keys */
function sorted(keys) {
  let from = keys;
  for (let w = 1; w < keys.length; w *= 2) {
    /** @type {string[]} */ const to = [];
    for (let s = 0; s < keys.length; s += 2 * w) {
      const mid = s + w < keys.length ? s + w : keys.length, end = s + 2 * w < keys.length ? s + 2 * w : keys.length;
      for (let i = s, j = mid, k = s; k < end; k++) {
        put(to, k, i < mid && (j >= end || from[i] <= from[j]) ? from[i++] : from[j++]);
      }
    }
    from = to;
  }
  return from;
}

/** @param {string | null} bad @param {object | null} [target] @param {boolean} [list] @param {string[]} [names]
 * @param {number} [count] @returns {Own} */
const fresh = (bad, target = null, list = false, names = [], count = 0) =>
  ({ __proto__: null, bad, list, target, names, count, values: [], end: -1, why: '' });

/** The name of the copy's `i`th key. @param {Own} own @param {number} i */
const nameAt = (own, i) => own.list ? '' + i : own.names[i];

/** Whether the `i`th key is enumerable data, describing it the first time a copy reaches it, so a key is described
 * only once every key before it has been copied, as the transform reads it; a key past a refusal is never described.
 * @param {Own} own @param {number} i */
function reach(own, i) {
  while (own.values.length <= i && own.end < 0) {
    const at = own.values.length;
    let entry;
    try {
      entry = apply(describe, undefined, [own.target, nameAt(own, at)]);
    } catch {
      own.end = at;
      own.why = UNREADABLE;
      break;
    }
    if (entry === undefined || entry.enumerable !== true || !apply(hasOwn, undefined, [entry, 'value'])) {
      own.end = at;
      own.why = HIDDEN;
      break;
    }
    put(own.values, at, entry.value);
  }
  return i < own.values.length;
}

/** One read of an object in the copy's order, each key counted before one is described. @param {Reads} reads
 * @param {object} value @returns {Own} */
function ownOf(reads, value) {
  let list = false, keys;
  try {
    list = apply(isArray, undefined, [value]);
    const proto = apply(protoOf, undefined, [value]);
    if (list ? proto !== ARRAY : proto !== OBJECT && proto !== null) return fresh('expected acyclic JSON data');
    keys = apply(ownKeys, undefined, [value]);
  } catch {
    return fresh(UNREADABLE);
  }
  step(reads, keys.length);
  for (let i = 0; i < keys.length; i += 1) if (typeof keys[i] !== 'string') return fresh('expected string keys');
  const names = /** @type {string[]} */ (keys);
  if (!list) return fresh(null, value, false, sorted(names), names.length);
  let entry;
  try {
    entry = apply(describe, undefined, [value, 'length']);
  } catch {
    return fresh(UNREADABLE);
  }
  const length = entry !== undefined && apply(hasOwn, undefined, [entry, 'value']) ? entry.value : undefined;
  if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH
    || names.length !== length + 1) return fresh('expected a dense list');
  return fresh(null, value, true, [], length);
}

/** The object's own data, read at most once per call. @param {Reads} reads @param {object} value @returns {Own} */
function rawOf(reads, value) {
  if (apply(mapHas, reads.raw, [value])) return apply(mapGet, reads.raw, [value]);
  const own = ownOf(reads, value);
  apply(mapSet, reads.raw, [value, own]);
  return own;
}

/** A refusal at the value's path, or at the argument for one a proxy makes unreadable, as the copy refuses it.
 * @param {Reads} reads @param {string} path @param {string} why @returns {never} */
const refuseAt = (reads, path, why) => refuse('mail-data', why === UNREADABLE ? reads.root : path, why);

/** A fresh copy of a value's JSON data. Every visit counts, and the depth is checked before anything else, so a
 * primitive deep down stops the call too. A value that is not JSON (undefined, a number that is not finite, a
 * function, a Symbol, a BigInt) is refused at its path, as the transform refuses it, and -0 is copied as 0.
 * @param {Reads} reads @param {unknown} value @param {string} path @param {number} depth @returns {unknown} */
function copyOf(reads, value, path, depth) {
  step(reads);
  if (depth > MAX_DEPTH) stop(reads, 'read-depth');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && value - value === 0) return value === 0 ? 0 : value;
  if (typeof value !== 'object') {
    // A function is asked whether it is a list first, as the transform asks it, so a revoked one is unreadable.
    if (typeof value === 'function') {
      try {
        apply(isArray, undefined, [value]);
      } catch {
        return refuseAt(reads, path, UNREADABLE);
      }
    }
    return refuseAt(reads, path, 'expected acyclic JSON data');
  }
  if (apply(setHas, reads.active, [value])) return refuseAt(reads, path, 'expected acyclic JSON data');
  const own = rawOf(reads, value);
  if (own.bad !== null) return refuseAt(reads, path, own.bad);
  apply(setAdd, reads.active, [value]);
  const copy = own.list ? [] : {};
  for (let i = 0; i < own.count; i += 1) {
    if (!reach(own, i)) refuseAt(reads, path, own.why);
    put(copy, nameAt(own, i), copyOf(reads, own.values[i], `${path}.${nameAt(own, i)}`, depth + 1));
  }
  apply(setDelete, reads.active, [value]);
  return copy;
}

/** The context's own `doc` or `schema`, read as the mail transform reads it: one description, a getter refused.
 * @param {Reads} reads @param {object} context @param {string} key */
function slot(reads, context, key) {
  step(reads);
  let entry;
  try {
    entry = apply(describe, undefined, [context, key]);
  } catch {
    return refuse('mail-data', 'context', 'expected a context that can be read');
  }
  if (entry !== undefined && !apply(hasOwn, undefined, [entry, 'value'])) {
    refuse('mail-data', 'context', 'expected doc and schema as data properties');
  }
  return entry?.value;
}

/** The context's own data `doc` and `schema`, copied; null or no context stays as it is. Only those two keys are
 * described, of a list or a record alike; an own `undefined` still counts as a visit and is left out.
 * @param {Reads} reads @param {unknown} context */
function contextOf(reads, context) {
  step(reads);
  if (context === null || (typeof context !== 'object' && typeof context !== 'function')) return context;
  const doc = slot(reads, context, 'doc'), schema = slot(reads, context, 'schema');
  /** @type {{ __proto__?: null, doc?: unknown, schema?: unknown }} */ const copy = { __proto__: null };
  // No `doc` or `schema` is the transform's default, not a value to refuse, though it still counts as a visit.
  reads.root = 'doc';
  if (doc === undefined) step(reads);
  else put(copy, 'doc', copyOf(reads, doc, 'doc', 1));
  reads.root = 'schema';
  if (schema === undefined) step(reads);
  else put(copy, 'schema', copyOf(reads, schema, 'schema', 1));
  return copy;
}

/** A fresh per-call memo and budget, with a stop token of its own. @returns {Reads} */
function newReads() {
  return /** @type {Reads} */ (/** @type {unknown} */ ({ __proto__: null, raw: construct(SavedWeakMap, []),
    active: construct(SavedWeakSet, []), steps: 0, stop: null, token: { __proto__: null }, root: 'section' }));
}

/** Own-data copies of the section and the context, read through one fresh memo. A read past MAX_STEPS or a copy
 * past MAX_DEPTH is a MailTransformError naming the argument; only this call's own token stops it.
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
