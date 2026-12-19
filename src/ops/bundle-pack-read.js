// What bundle-pack.js reads from its caller: a section, options and bundles, each object read once per reader into
// a record of its own data. One reader serves one public call, and every argument of that call shares its WeakMap
// memo, which keeps both what an object read as and how it failed: a second visit, a revoked proxy's included,
// never touches the object again and comes out the same. Every own key is listed and described, string and symbol,
// enumerable or not, before a value is visited: an accessor anywhere is refused before a getter can run, every
// value behind a data key is visited (so a cycle or a trap behind a hidden or symbol key is found too), and only
// then is a symbol or hidden key refused, as JSON data has neither. A list is read only when its own data `length`
// is a whole number from 0 to 2^32 - 1 and its own keys are exactly that many index keys below it plus `length`:
// a hole, a stray or symbol key or a lying length is refused before an item is described. A function, a callable
// proxy too, is refused before a trap can fire. Every visit (a primitive, an omitted argument, an undefined
// value and a memo hit included) and every listed key spends one step of the reader's budget, and nesting past
// DEPTH is refused. A copy is fresh on every visit, as before, so two members that share a subtree never share its
// copy. Copies are ordinary objects and lists, defined, never assigned. Every built-in is taken at load.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap, SavedTypeError = TypeError;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const ownKeys = SavedReflect.ownKeys, describe = SavedReflect.getOwnPropertyDescriptor;
const protoOf = SavedReflect.getPrototypeOf, hasOwn = SavedObject.hasOwn, freeze = SavedObject.freeze;
const isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger, isFinite = SavedNumber.isFinite;
const sort = SavedArray.prototype.sort, ARRAY = SavedArray.prototype, OBJECT = SavedObject.prototype;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How many visits and own keys one call may read before it is refused. */
export const STEPS = 1000000;
/** How deep the caller's data may nest: a value below the 256th nested object is refused. */
export const DEPTH = 256;
const MAX_LENGTH = 0xffffffff;
const OPEN = 0, DONE = 1, FAILED = 2;

const PLAIN = 'expected acyclic JSON data';
const DENSE = 'expected a dense list';
const DATA = 'expected enumerable data properties';
const STRINGS = 'expected string keys';
const UNREADABLE = 'cannot be read as JSON data';

/** @typedef {{ __proto__: null, state: number, list: boolean, names: string[], values: unknown[],
 *   error: unknown }} Entry */
/** @typedef {{ __proto__: null, steps: number, stop: object, memo: WeakMap<object, Entry> }} Reader */

/** What a missing descriptor reads as, so an own `{ value: undefined }` stays one. */
const MISSING = freeze({ __proto__: null });

/** Defines `value` at `key` as plain data: no setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** @param {string} message @returns {never} */
function fail(message) {
  throw construct(SavedTypeError, [message]);
}

/** A fresh reader for one public call: its budget, its own stop and its memo. @returns {Reader} */
export function newReader() {
  return { __proto__: null, steps: 0, stop: { __proto__: null }, memo: construct(SavedWeakMap, []) };
}

/** Spends `count` steps of the reader's budget, or throws its own stop. @param {Reader} reader @param {number} count */
export function spend(reader, count) {
  reader.steps += count;
  if (reader.steps > STEPS) throw reader.stop;
}

/** An array index written the one way String writes it, else -1. @param {PropertyKey} key */
function indexKey(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && `${index}` === key ? index : -1;
}

/** One own descriptor, or MISSING; a trap's throw becomes a TypeError of ours. @param {Reader} reader
 * @param {object} value @param {PropertyKey} key */
function entryOf(reader, value, key) {
  try {
    const entry = apply(describe, undefined, [value, key]);
    return entry === undefined ? MISSING : entry;
  } catch (error) {
    if (error === reader.stop) throw error;
    return fail(UNREADABLE);
  }
}

/** @param {object} entry @returns {entry is PropertyDescriptor} */
const isData = (entry) => entry !== MISSING && apply(hasOwn, undefined, [entry, 'value']);

/** A list's items by index, every key and the length checked before an item is described.
 * @param {Reader} reader @param {object} value @param {PropertyKey[]} keys @param {string} path */
function readList(reader, value, keys, path) {
  let at = -1;
  for (let i = 0; i < keys.length; i++) if (keys[i] === 'length') at = i;
  const size = at < 0 ? MISSING : entryOf(reader, value, 'length');
  const length = isData(size) ? size.value : -1;
  if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH
    || keys.length !== length + 1) fail(`${path} ${DENSE}`);
  for (let i = 0; i < keys.length; i++) {
    if (i !== at && (indexKey(keys[i]) < 0 || indexKey(keys[i]) >= length)) fail(`${path} ${DENSE}`);
  }
  /** @type {unknown[]} */ const values = [];
  for (let i = 0; i < keys.length; i++) {
    if (i === at) continue;
    const entry = entryOf(reader, value, keys[i]);
    if (!isData(entry) || entry.enumerable !== true) fail(`${path} ${DATA}`);
    put(values, indexKey(keys[i]), entry.value);
  }
  return values;
}

/** A record's every own key described before a value is visited; what JSON keeps is returned in string order,
 * and what it cannot keep is visited, then refused. @param {Reader} reader @param {object} value
 * @param {PropertyKey[]} keys @param {number} depth @param {string} path @param {Entry} entry */
function readRecord(reader, value, keys, depth, path, entry) {
  /** @type {string[]} */ const names = [];
  /** @type {PropertyDescriptor[]} */ const found = [];
  for (let i = 0; i < keys.length; i++) {
    const own = entryOf(reader, value, keys[i]);
    if (!isData(own)) fail(`${path} ${DATA}`);
    put(found, i, own);
  }
  let symbol = false, hidden = false;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key !== 'string') symbol = true;
    else if (found[i].enumerable !== true) hidden = true;
    else put(names, names.length, key);
  }
  apply(sort, names, []);
  /** @type {Record<string, number>} */ const slot = { __proto__: null };
  for (let i = 0; i < keys.length; i++) if (typeof keys[i] === 'string') put(slot, keys[i], i);
  /** @type {unknown[]} */ const values = [];
  for (let i = 0; i < names.length; i++) put(values, i, found[slot[names[i]]].value);
  // Each value JSON cannot keep is still visited, and only then refused.
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key === 'string' && found[i].enumerable === true) continue;
    copyAt(reader, found[i].value, depth + 1, typeof key === 'string' ? `${path}.${key}` : `${path}.<symbol>`);
  }
  if (symbol) fail(`${path} ${STRINGS}`);
  if (hidden) fail(`${path} ${DATA}`);
  entry.names = names;
  return values;
}

/** The first read of one object, into `entry`. @param {Reader} reader @param {object} value @param {number} depth
 * @param {string} path @param {Entry} entry */
function readOnce(reader, value, depth, path, entry) {
  /** @type {boolean} */ let list, plain;
  /** @type {PropertyKey[]} */ let keys;
  try {
    list = apply(isArray, undefined, [value]);
    const proto = apply(protoOf, undefined, [value]);
    plain = list ? proto === ARRAY : proto === OBJECT || proto === null;
  } catch {
    return fail(UNREADABLE);
  }
  if (!plain) fail(`${path} ${PLAIN}`);
  try {
    keys = apply(ownKeys, undefined, [value]);
  } catch {
    return fail(UNREADABLE);
  }
  spend(reader, keys.length);
  entry.list = list;
  entry.values = list ? readList(reader, value, keys, path) : readRecord(reader, value, keys, depth, path, entry);
}

/** A fresh copy of `value` at `depth`, each object read once per reader. @param {Reader} reader
 * @param {unknown} value @param {number} depth @param {string} path @returns {unknown} */
function copyAt(reader, value, depth, path) {
  spend(reader, 1);
  if (depth > DEPTH) fail(`${path} nests deeper than ${DEPTH} levels`);
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && apply(isFinite, undefined, [value])) return value === 0 ? 0 : value;
  if (typeof value !== 'object') return fail(`${path} ${PLAIN}`);
  let entry = apply(weakGet, reader.memo, [value]);
  if (entry !== undefined && entry.state === FAILED) throw entry.error;
  if (entry !== undefined && entry.state === OPEN) fail(`${path} ${PLAIN}`);
  if (entry === undefined) {
    entry = { __proto__: null, state: OPEN, list: false, names: [], values: [], error: undefined };
    apply(weakSet, reader.memo, [value, entry]);
    try {
      readOnce(reader, value, depth, path, entry);
      const copy = build(reader, entry, depth, path);
      entry.state = DONE;
      return copy;
    } catch (error) {
      entry.state = FAILED;
      entry.error = error;
      throw error;
    }
  }
  return build(reader, entry, depth, path);
}

/** A fresh ordinary copy of a read entry, its members visited again. @param {Reader} reader @param {Entry} entry
 * @param {number} depth @param {string} path */
function build(reader, entry, depth, path) {
  const values = entry.values;
  /** @type {object} */ const copy = entry.list ? [] : {};
  for (let i = 0; i < values.length; i++) {
    const key = entry.list ? `${i}` : entry.names[i];
    put(copy, key, copyAt(reader, values[i], depth + 1, `${path}.${key}`));
  }
  return copy;
}

/** The caller's value as JSON data, read through `reader`; `name` starts its paths. @param {Reader} reader
 * @param {unknown} value @param {string} name @returns {unknown} */
export const readData = (reader, value, name) => copyAt(reader, value, 0, name);

/** Runs `body` with a fresh reader; past the budget the call is refused as too large, never cut short.
 * @template T @param {(reader: Reader) => T} body @returns {T} */
export function withReader(body) {
  const reader = newReader();
  try {
    return body(reader);
  } catch (error) {
    if (error === reader.stop) fail(`the bundle input needs more than ${STEPS} read steps`);
    throw error;
  }
}
