// What bundle-pack.js reads from its caller: a section, options and bundles, each object read once per reader into
// a record of its own data. One reader serves one public call, and every argument of that call shares its WeakMap
// memo, which keeps both what an object read as and how it failed: a second visit, a revoked proxy's included,
// never touches the object again and comes out the same. Every own key is listed and described, string and symbol,
// enumerable or not, before a value is visited: an accessor anywhere is refused before a getter can run. Then every
// value behind every data key is visited, a list's `length` and hidden items included, so a cycle, a trap or depth
// behind a hidden or symbol key is found too, and only then is a symbol or hidden key refused, as JSON data has
// neither. A list is read only when its own data `length` is a whole number from 0 to 2^32 - 1 and its own keys are
// exactly that many index keys below it plus `length`: a hole, a stray or symbol key or a lying length is refused
// before an item is described. A function, a callable proxy too, is refused before a trap can fire. Every visit (a
// primitive, an omitted argument, an undefined value and a memo hit included), every listed key and every sort
// comparison spends one step of the reader's budget, and nesting past DEPTH is refused. A copy is fresh on every
// visit, as before, so two members that share a subtree never share its copy. Copies are ordinary objects and
// lists, defined, never assigned. Every built-in is taken at load.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap, SavedTypeError = TypeError;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const ownKeys = SavedReflect.ownKeys, describe = SavedReflect.getOwnPropertyDescriptor;
const protoOf = SavedReflect.getPrototypeOf, hasOwn = SavedObject.hasOwn, freeze = SavedObject.freeze;
const isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger, isFinite = SavedNumber.isFinite;
const sort = SavedArray.prototype.sort, ARRAY = SavedArray.prototype, OBJECT = SavedObject.prototype;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How many steps one call may spend before it is refused. */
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

/** A missing descriptor, so an own `{ value: undefined }` stays one. */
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

/** A reader for one public call: its budget, stop and memo. @returns {Reader} */
export function newReader() {
  return { __proto__: null, steps: 0, stop: { __proto__: null }, memo: construct(SavedWeakMap, []) };
}

/** Spends `count` steps of the reader's budget, or throws its own stop. @param {Reader} reader @param {number} count */
export function spend(reader, count) {
  reader.steps += count;
  if (reader.steps > STEPS) throw reader.stop;
}

/** Code-unit order, as the default sort, each comparison spent. @param {Reader} reader
 * @returns {(a: string, b: string) => number} */
export const byKey = (reader) => (a, b) => {
  spend(reader, 1);
  return a < b ? -1 : a > b ? 1 : 0;
};

/** Sorts `keys` in place by `byKey`. @param {Reader} reader @param {string[]} keys */
export const sortKeys = (reader, keys) => apply(sort, keys, [byKey(reader)]);

/** An array index written the one way String writes it, else -1. @param {PropertyKey} key */
function indexKey(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && `${index}` === key ? index : -1;
}

/** One own descriptor, or MISSING; a trap's throw becomes our TypeError. @param {Reader} reader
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

/** Every own key's descriptor, an accessor refused before a value is visited. @param {Reader} reader
 * @param {object} value @param {PropertyKey[]} keys @param {string} path @returns {PropertyDescriptor[]} */
function describeAll(reader, value, keys, path) {
  /** @type {PropertyDescriptor[]} */ const found = [];
  for (let i = 0; i < keys.length; i++) {
    const own = entryOf(reader, value, keys[i]);
    if (!isData(own)) fail(`${path} ${DATA}`);
    put(found, i, own);
  }
  return found;
}

/** A list's copy: the length and every key checked before an item is described, then the length and every item
 * visited, hidden items too, before a hidden item is refused. @param {Reader} reader @param {object} value
 * @param {PropertyKey[]} keys @param {number} depth @param {string} path @param {Entry} entry */
function readList(reader, value, keys, depth, path, entry) {
  let at = -1;
  for (let i = 0; i < keys.length; i++) if (keys[i] === 'length') at = i;
  const size = at < 0 ? MISSING : entryOf(reader, value, 'length');
  const length = isData(size) ? size.value : -1;
  if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH
    || keys.length !== length + 1) fail(`${path} ${DENSE}`);
  for (let i = 0; i < keys.length; i++) {
    if (i !== at && (indexKey(keys[i]) < 0 || indexKey(keys[i]) >= length)) fail(`${path} ${DENSE}`);
  }
  const found = describeAll(reader, value, keys, path);
  copyAt(reader, length, depth + 1, `${path}.length`);
  /** @type {PropertyDescriptor[]} */ const items = [];
  for (let i = 0; i < keys.length; i++) if (i !== at) put(items, indexKey(keys[i]), found[i]);
  /** @type {unknown[]} */ const values = [], copy = [];
  let hidden = false;
  for (let i = 0; i < length; i++) {
    put(copy, i, copyAt(reader, items[i].value, depth + 1, `${path}.${i}`));
    put(values, i, items[i].value);
    if (items[i].enumerable !== true) hidden = true;
  }
  if (hidden) fail(`${path} ${DATA}`);
  entry.values = values;
  return copy;
}

/** A record's copy: every own key described, then every value visited, the ones JSON keeps first in string order,
 * then the hidden and symbol-keyed ones, which are refused only after. @param {Reader} reader @param {object} value
 * @param {PropertyKey[]} keys @param {number} depth @param {string} path @param {Entry} entry */
function readRecord(reader, value, keys, depth, path, entry) {
  const found = describeAll(reader, value, keys, path);
  /** @type {string[]} */ const names = [];
  /** @type {Record<string, number>} */ const slot = { __proto__: null };
  let symbol = false, hidden = false;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key !== 'string') symbol = true;
    else if (found[i].enumerable !== true) hidden = true;
    else {
      put(names, names.length, key);
      put(slot, key, i);
    }
  }
  sortKeys(reader, names);
  /** @type {unknown[]} */ const values = [];
  /** @type {Record<string, unknown>} */ const copy = {};
  for (let i = 0; i < names.length; i++) {
    const item = found[slot[names[i]]].value;
    put(values, i, item);
    put(copy, names[i], copyAt(reader, item, depth + 1, `${path}.${names[i]}`));
  }
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key === 'string' && found[i].enumerable === true) continue;
    copyAt(reader, found[i].value, depth + 1, typeof key === 'string' ? `${path}.${key}` : `${path}.<symbol>`);
  }
  if (symbol) fail(`${path} ${STRINGS}`);
  if (hidden) fail(`${path} ${DATA}`);
  entry.names = names;
  entry.values = values;
  return copy;
}

/** The first read of one object, into `entry`, and its first copy. @param {Reader} reader @param {object} value
 * @param {number} depth @param {string} path @param {Entry} entry @returns {object} */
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
  return list ? readList(reader, value, keys, depth, path, entry) : readRecord(reader, value, keys, depth, path, entry);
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
  if (entry !== undefined) return build(reader, entry, depth, path);
  entry = { __proto__: null, state: OPEN, list: false, names: [], values: [], error: undefined };
  apply(weakSet, reader.memo, [value, entry]);
  try {
    const copy = readOnce(reader, value, depth, path, entry);
    entry.state = DONE;
    return copy;
  } catch (error) {
    entry.state = FAILED;
    entry.error = error;
    throw error;
  }
}

/** A fresh ordinary copy of a read entry, its members (a list's length too) visited again. @param {Reader} reader
 * @param {Entry} entry @param {number} depth @param {string} path */
function build(reader, entry, depth, path) {
  const values = entry.values;
  if (entry.list) copyAt(reader, values.length, depth + 1, `${path}.length`);
  /** @type {object} */ const copy = entry.list ? [] : {};
  for (let i = 0; i < values.length; i++) {
    const key = entry.list ? `${i}` : entry.names[i];
    put(copy, key, copyAt(reader, values[i], depth + 1, `${path}.${key}`));
  }
  return copy;
}

/** The caller's value as JSON data; `name` starts its paths. @param {Reader} reader
 * @param {unknown} value @param {string} name @returns {unknown} */
export const readData = (reader, value, name) => copyAt(reader, value, 0, name);

/** Runs `body` with a fresh reader; past the budget the call is refused, never cut short.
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
