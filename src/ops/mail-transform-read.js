// What mail-transform.js reads from its caller: a section, a context's doc and schema, and a mail candidate, each
// object read once per reader. One reader serves one public call; its WeakMap memo keeps what an object read as and
// how it failed, so a second visit, a revoked proxy's included, never touches the object again. Every own key, string
// or symbol, enumerable or not, is described before a value is visited, so no getter runs; every value behind a data
// key is visited, a list's `length` and hidden items too, before a symbol or hidden key is refused. A list needs an
// own data `length` up to 2^32 - 1 and exactly that many index keys: a hole, a stray key or a lying length is refused
// before an item is described. A function, a callable proxy too, is refused before a trap fires. Each visit (memo
// hits too), listed key and sort comparison spends a step, and nesting past DEPTH is refused. Copies are fresh per
// visit, ordinary data as copyData made, defined, never assigned. Refusals are MailTransformErrors at copyData's paths.
import { refuse } from './mail-context.js';
import { append, describeOnce, MISSING, put, sortKeys, spend, STEPS } from './mail-transform-budget.js';

export { STEPS };

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap;
const apply = SavedReflect.apply, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, hasOwn = SavedObject.hasOwn;
const isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger, isFinite = SavedNumber.isFinite;
const ARRAY = SavedArray.prototype, OBJECT = SavedObject.prototype;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How deep the caller's data may nest: a value below the 256th nested object is refused. */
export const DEPTH = 256;
const MAX_LENGTH = 0xffffffff;
const OPEN = 0, DONE = 1, FAILED = 2;

const PLAIN = 'expected acyclic JSON data';
const DENSE = 'expected a dense list';
const DATA = 'expected enumerable data properties';
const STRINGS = 'expected string keys';
const UNREADABLE = 'expected JSON data that can be read';

/** @typedef {import('./mail-transform-budget.js').Entry} Entry */
/** @typedef {import('./mail-transform-budget.js').Reader} Reader */

/** @param {string} path @param {string} message @returns {never} */
const invalid = (path, message) => refuse('mail-data', path, message);

/** An array index written the one way String writes it, else -1. @param {PropertyKey} key */
function indexKey(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && `${index}` === key ? index : -1;
}

/** @param {object} entry @returns {entry is PropertyDescriptor} */
const isData = (entry) => entry !== MISSING && apply(hasOwn, undefined, [entry, 'value']);
/** @param {PropertyDescriptor} entry */
const shown = (entry) => apply(hasOwn, undefined, [entry, 'enumerable']) && entry.enumerable === true;

/** Every own key's descriptor, an accessor refused before a value is visited.
 * @param {Reader} reader @param {object} value @param {PropertyKey[]} keys @param {string} path
 * @returns {PropertyDescriptor[]} */
function describeAll(reader, value, keys, path) {
  /** @type {PropertyDescriptor[]} */ const found = [];
  for (let i = 0; i < keys.length; i++) {
    const own = describeOnce(reader, value, keys[i]);
    if (!isData(own)) invalid(path, DATA);
    put(found, i, own);
  }
  return found;
}

/** A list's copy: length and keys checked first, then every item visited before a hidden one is refused.
 * @param {Reader} reader @param {object} value
 * @param {PropertyKey[]} keys @param {number} depth @param {string} path @param {Entry} entry */
function readList(reader, value, keys, depth, path, entry) {
  let at = -1;
  for (let i = 0; i < keys.length; i++) if (keys[i] === 'length') at = i;
  const size = at < 0 ? MISSING : describeOnce(reader, value, 'length');
  const length = isData(size) ? size.value : -1;
  if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH
    || keys.length !== length + 1) invalid(path, DENSE);
  for (let i = 0; i < keys.length; i++) {
    if (i !== at && (indexKey(keys[i]) < 0 || indexKey(keys[i]) >= length)) invalid(path, DENSE);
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
    if (!shown(items[i])) hidden = true;
  }
  if (hidden) invalid(path, DATA);
  entry.values = values;
  return copy;
}

/** A record's copy: every value visited, JSON's in string order, then hidden and symbol-keyed ones, refused after.
 * @param {Reader} reader @param {object} value
 * @param {PropertyKey[]} keys @param {number} depth @param {string} path @param {Entry} entry */
function readRecord(reader, value, keys, depth, path, entry) {
  const found = describeAll(reader, value, keys, path);
  /** @type {string[]} */ const names = [];
  /** @type {Record<string, number>} */ const slot = { __proto__: null };
  let symbol = false, hidden = false;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key !== 'string') symbol = true;
    else if (!shown(found[i])) hidden = true;
    else {
      append(names, key);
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
    if (typeof key === 'string' && shown(found[i])) continue;
    copyAt(reader, found[i].value, depth + 1, typeof key === 'string' ? `${path}.${key}` : `${path}.<symbol>`);
  }
  if (symbol) invalid(path, STRINGS);
  if (hidden) invalid(path, DATA);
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
    throw reader.unreadable;
  }
  if (!plain) invalid(path, PLAIN);
  try {
    keys = apply(ownKeys, undefined, [value]);
  } catch {
    throw reader.unreadable;
  }
  spend(reader, keys.length);
  entry.list = list;
  return list ? readList(reader, value, keys, depth, path, entry) : readRecord(reader, value, keys, depth, path, entry);
}

/** A fresh copy of `value` at `depth`, each object read once per reader. @param {Reader} reader
 * @param {unknown} value @param {number} depth @param {string} path @returns {unknown} */
function copyAt(reader, value, depth, path) {
  spend(reader, 1);
  if (depth > DEPTH) invalid(path, `nests deeper than ${DEPTH} levels`);
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && apply(isFinite, undefined, [value])) return value === 0 ? 0 : value;
  if (typeof value !== 'object') return invalid(path, PLAIN);
  let entry = apply(weakGet, reader.memo, [value]);
  if (entry !== undefined && entry.state === FAILED) throw entry.error;
  if (entry !== undefined && entry.state === OPEN) invalid(path, PLAIN);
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

/** The caller's value as JSON data; `name` starts its paths. A trap that throws is refused at `name`, as copyData
 * was, and so is a read past the budget. @param {Reader} reader @param {unknown} value @param {string} name
 * @returns {unknown} */
export function readArg(reader, value, name) {
  try {
    return copyAt(reader, value, 0, name);
  } catch (error) {
    if (error === reader.unreadable) invalid(name, UNREADABLE);
    if (error === reader.stop) invalid(name, `needs more than ${STEPS} read steps`);
    throw error;
  }
}

/** What this reader made of `value` so far: a failed read rethrows its refusal; a finished one is its entry, else
 * undefined. @param {Reader} reader @param {object} value @returns {Entry | undefined} */
export function readSoFar(reader, value) {
  spend(reader, 1);
  const entry = apply(weakGet, reader.memo, [value]);
  if (entry !== undefined && entry.state === FAILED) throw entry.error;
  return entry !== undefined && entry.state === DONE ? entry : undefined;
}
