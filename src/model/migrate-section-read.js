// The stored-section reader's reads of caller data (migrate-section.js). Every built-in is taken here, at load, and
// called through the saved Reflect.apply, so page code that replaces an Array, Object, String or WeakMap member, or
// plants a key on Object.prototype or Array.prototype, decides nothing. Caller data is read once per call: each value
// by one ownKeys and one descriptor per key, a list's length by its own descriptor, and a value met again (an alias)
// from the copy already made, never from the caller. Lookups are records with no prototype.
const GLOBAL = globalThis;
const SavedReflect = GLOBAL.Reflect, SavedObject = GLOBAL.Object, SavedArray = GLOBAL.Array;
const { apply, construct, ownKeys, defineProperty: define, getPrototypeOf: protoOf } = SavedReflect;
const { getOwnPropertyDescriptor: describe, hasOwn, create } = SavedObject;
const isArray = SavedArray.isArray, ARRAY = SavedArray.prototype, OBJECT = SavedObject.prototype;
const sortList = ARRAY.sort, isFinite = GLOBAL.Number.isFinite, SavedWeakMap = GLOBAL.WeakMap;
const wmGet = SavedWeakMap.prototype.get, wmSet = SavedWeakMap.prototype.set;
const slice = GLOBAL.String.prototype.slice, charCodeAt = GLOBAL.String.prototype.charCodeAt;
const MAX_LENGTH = 0xffffffff, ITERATOR = GLOBAL.Symbol.iterator;
// One read visits at most MAX_STEPS values and keys, an alias's copy counted each time it is copied, and nests at
// most MAX_DEPTH deep, so a shared-reference bomb or a deep chain is a refusal, never a hang or a stack overflow.
export const MAX_STEPS = 250000, MAX_DEPTH = 64;
/** @type {WeakMap<object, number>} */
const SPENT = construct(SavedWeakMap, []);

/** Calls a built-in taken at load. @param {Function} fn @param {unknown} self @param {unknown[]} args */
export const call = (fn, self, args) => apply(fn, self, args);

/** A record with no prototype, so a key planted on Object.prototype is never one of its keys.
 * @returns {Record<string, unknown>} */
export const record = () => call(create, undefined, [null]);

/** Whether `key` is an own key of `target`. @param {object} target @param {string} key */
export const owns = (target, key) => call(hasOwn, undefined, [target, key]);

/** Defines `value` at `key` as plain data: no setter, index setter or __proto__ sees it.
 * @param {object} target @param {string | number | symbol} key @param {unknown} value */
export function put(target, key, value) {
  const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  call(define, undefined, [target, key, entry]);
}

/** Appends `value` to a list of ours. @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);

/** A record with no prototype of each pair. @param {[string, unknown][]} pairs */
export function lookupOf(pairs) {
  const out = record();
  for (let i = 0; i < pairs.length; i++) put(out, pairs[i][0], pairs[i][1]);
  return out;
}

/** Names with no prototype: `has` is its own, never Set.prototype's. @param {string[]} names */
export function setOf(names) {
  const keys = record();
  for (let i = 0; i < names.length; i++) put(keys, names[i], true);
  return { __proto__: null, has: (/** @type {string} */ key) => owns(keys, key) };
}

/** A list of ours with its own iterator, so a spread of it never calls Array.prototype's.
 * @template T @param {T[]} list @returns {T[]} */
export function spreadable(list) {
  put(list, ITERATOR, () => {
    let i = 0;
    const next = () => (i < list.length ? { done: false, value: list[i++] } : { done: true, value: undefined });
    return { __proto__: null, next };
  });
  return list;
}

/** @param {string} code @param {string} path @param {string} message @returns {import('./types.js').Finding} */
export const finding = (code, path, message) => ({ code, path, message });

/** Seam 1 reads blocks by id; each must be a record with a string id and type. @param {unknown} blocks */
export function blockFindings(blocks) {
  if (!isList(blocks)) return spreadable([finding('blocks', 'blocks', 'blocks is a list')]);
  /** @type {import('./types.js').Finding[]} */ const out = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = own(blocks, i), id = own(block, 'id'), type = own(block, 'type');
    if (!isRecordCopy(block) || typeof id !== 'string' || id === '' || typeof type !== 'string' || type === '')
      append(out, finding('block', `blocks.${i}`, 'a block is an object with a string id and type'));
  }
  return spreadable(out);
}

/** The own data value at `key` of a value this reader made (a copy or a finding list): one descriptor, so nothing
 * inherited is read and no accessor runs. @param {unknown} value @param {string | number} key @returns {unknown} */
export function own(value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  const entry = call(describe, undefined, [value, key]);
  return entry === undefined || !call(hasOwn, undefined, [entry, 'value']) ? undefined : entry.value;
}

/** A record of this reader's copy: an object that is no list. @param {unknown} value
 * @returns {value is Record<string, unknown>} */
export const isRecordCopy = (value) => value !== null && typeof value === 'object'
  && !call(isArray, undefined, [value]);

/** Whether `value` is a list. @param {unknown} value @returns {value is unknown[]} */
export const isList = (value) => call(isArray, undefined, [value]);

/** The own keys of a value of ours, a list's length left out. @param {object} value @returns {string[]} */
export function keysOf(value) {
  const keys = call(ownKeys, undefined, [value]), list = isList(value);
  /** @type {string[]} */ const out = [];
  for (let i = 0; i < keys.length; i++) if (typeof keys[i] === 'string' && !(list && keys[i] === 'length'))
    append(out, keys[i]);
  return out;
}

/** The list sorted in place by the saved sort. @template T @param {T[]} list @param {(a: T, b: T) => number} by */
export const sortBy = (list, by) => call(sortList, list, [by]);

/** `path` without its leading `section` and the dot after it. @param {string} path */
export function relative(path) {
  const rest = call(slice, path, [0, 7]) === 'section' ? call(slice, path, [7]) : path;
  return call(charCodeAt, rest, [0]) === 46 ? call(slice, rest, [1]) : rest;
}

/** The list index `key` names, or -1 when it names none. @param {string} key */
function indexOf(key) {
  if (key.length < 1 || key.length > 10 || (key.length > 1 && call(charCodeAt, key, [0]) === 48)) return -1;
  let index = 0;
  for (let i = 0; i < key.length; i++) {
    const digit = call(charCodeAt, key, [i]) - 48;
    if (digit < 0 || digit > 9) return -1;
    index = index * 10 + digit;
  }
  return index;
}

/** @typedef {{ copy: object, done: boolean }} Copied */
/** @typedef {(path: string, message: string) => never} Corrupt */

/** Spends `cost` of the read's steps at `depth`: past MAX_STEPS or MAX_DEPTH the whole read is unreadable, as a
 * read too deep for the stack always was. @param {WeakMap<object, Copied>} seen @param {number} cost
 * @param {number} depth @param {Corrupt} corrupt */
function spend(seen, cost, depth, corrupt) {
  const spent = (call(wmGet, SPENT, [seen]) ?? 0) + cost;
  call(wmSet, SPENT, [seen, spent]);
  if (depth > MAX_DEPTH || spent > MAX_STEPS) corrupt('section', 'cannot be read as JSON data');
}

/** A deep copy of a value this reader made, for a value the caller gave twice: the copies share nothing. Every node
 * copied spends steps, so an alias met again and again cannot grow the copy past the read's budget.
 * @param {unknown} value @param {number} depth @param {WeakMap<object, Copied>} seen @param {Corrupt} corrupt
 * @returns {unknown} */
function clone(value, depth, seen, corrupt) {
  if (value === null || typeof value !== 'object') return value;
  const copy = isList(value) ? [] : {}, keys = keysOf(value);
  spend(seen, 1 + keys.length, depth, corrupt);
  for (let i = 0; i < keys.length; i++) put(copy, keys[i], clone(own(value, keys[i]), depth + 1, seen, corrupt));
  return copy;
}
/** @typedef {(path: string, keys: (string | symbol)[]) => string[]} KeysIn */

/** A fresh memo of the values copied in one read. @returns {WeakMap<object, Copied>} */
export const memo = () => construct(SavedWeakMap, []);

/** The length of a list read from its own descriptor, checked against its own keys: an integer to 2^32 - 1, every
 * other own key an index below it, and as many indexes as the length says; else -1.
 * @param {object} value @param {readonly (string | symbol)[]} keys */
function denseLength(value, keys) {
  const entry = call(describe, undefined, [value, 'length']);
  const length = entry !== undefined && call(hasOwn, undefined, [entry, 'value']) ? entry.value : -1;
  if (typeof length !== 'number' || length !== length - (length % 1) || length < 0 || length > MAX_LENGTH) return -1;
  let count = 0;
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] === 'length') continue;
    const index = indexOf(/** @type {string} */ (keys[i]));
    if (index < 0 || index >= length) return -1;
    count++;
  }
  return count === length ? length : -1;
}

/**
 * Stored JSON data copied in the input's own key order: own enumerable data properties only, entries defined, never
 * assigned, so no getter or setter runs and a "__proto__" key stays a key. A cycle, a getter, a hole, a symbol key or
 * a value that is no JSON is `corrupt` at its path. A value is entered in `seen` before its entries are read, so a
 * cycle is found and an alias is copied from the copy already made. `keysIn` gives the keys in the order copied.
 * Each value and key spends one of the read's MAX_STEPS, and `depth` (0 at the root) may reach MAX_DEPTH.
 * @param {unknown} value @param {string} path @param {WeakMap<object, Copied>} seen @param {Corrupt} corrupt
 * @param {KeysIn} keysIn @param {number} [depth] @returns {unknown}
 */
export function copyStored(value, path, seen, corrupt, keysIn, depth = 0) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && call(isFinite, undefined, [value])) return value === 0 ? 0 : value;
  const met = /** @type {Copied | undefined} */ (call(wmGet, seen, [value]));
  if (met !== undefined) {
    return met.done ? clone(met.copy, depth, seen, corrupt) : corrupt(path, 'expected acyclic JSON data');
  }
  spend(seen, 1, depth, corrupt);
  const list = isList(value);
  const object = /** @type {object} */ (value);
  const proto = value !== null && typeof value === 'object' ? call(protoOf, undefined, [object]) : undefined;
  if (list ? proto !== ARRAY : proto !== OBJECT && proto !== null) corrupt(path, 'expected acyclic JSON data');
  const keys = keysIn(path, call(ownKeys, undefined, [object]));
  spend(seen, keys.length, depth, corrupt);
  const length = list ? denseLength(object, keys) : keys.length;
  if (length < 0) corrupt(path, 'expected a dense list');
  const copy = list ? [] : {};
  const entry = /** @type {Copied} */ (/** @type {unknown} */ (record()));
  put(entry, 'copy', copy);
  put(entry, 'done', false);
  call(wmSet, seen, [object, entry]);
  for (let i = 0; i < length; i++) {
    const key = list ? `${i}` : keys[i];
    const field = call(describe, undefined, [object, key]);
    if (field === undefined || field.enumerable !== true || !call(hasOwn, undefined, [field, 'value'])) {
      corrupt(path, 'expected enumerable data properties');
    }
    put(copy, key, copyStored(field.value, `${path}.${key}`, seen, corrupt, keysIn, depth + 1));
  }
  put(entry, 'done', true);
  return copy;
}
