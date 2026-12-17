// Own-data readers for stored values that may be proxies: each reads own enumerable data properties only, runs no
// accessor, never reaches a prototype, and never throws what a trap throws. They also run beside page code that may
// have replaced a prototype's member, so they lean on none: no iterator, no array, regexp or Set method, no
// descriptor or index assignment that a prototype could intercept. Loops are indexed, over fresh arrays.

// Set's own methods, taken once, so a page that replaces Set.prototype.has cannot make every value look seen.
const setHas = Set.prototype.has;
const setAdd = Set.prototype.add;
const setDelete = Set.prototype.delete;

/** Defines `value` at `key` as plain data. The descriptor has no prototype, so an inherited `get` or `set` cannot
 * make it mixed, and defining runs no setter and keeps a key named __proto__ as data.
 * @param {object} target @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  Object.defineProperty(target, key, /** @type {PropertyDescriptor} */ (entry));
}

/** An array index, 0 to 2^32 - 2, written the one way String writes it. @param {string} key */
function isIndex(key) {
  const index = +key;
  return Number.isInteger(index) && index >= 0 && index < 0xffffffff && `${index}` === key;
}

/** Array.isArray, but a revoked proxy is no list. @param {unknown} value @returns {value is unknown[]} */
export function isList(value) {
  try {
    return Array.isArray(value);
  } catch {
    return false;
  }
}

/** One read of each own enumerable data property, into a record with no prototype; no accessor runs. A value that is
 * not an object has none; one a trap makes unreadable is null. @param {unknown} value */
export function ownData(value) {
  /** @type {Record<string, unknown>} */ const data = Object.create(null);
  if (value === null || typeof value !== 'object') return data;
  try {
    const keys = Reflect.ownKeys(value);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') continue;
      const entry = Object.getOwnPropertyDescriptor(value, key);
      if (entry !== undefined && entry.enumerable === true && Object.hasOwn(entry, 'value')) data[key] = entry.value;
    }
    return data;
  } catch {
    return null;
  }
}

/** A list's own items by array index, in index order: holes, accessors, Array.prototype and keys no array could
 * hold never supply one. An ordinary record lists its index keys in ascending order, so no sort is needed.
 * @param {unknown} list @returns {[number, unknown][]} */
export function ownItems(list) {
  const data = isList(list) ? ownData(list) : null;
  /** @type {[number, unknown][]} */ const items = [];
  if (!data) return items;
  const keys = Object.keys(data);
  for (let i = 0; i < keys.length; i++) {
    if (isIndex(keys[i])) put(items, items.length, [+keys[i], data[keys[i]]]);
  }
  return items;
}

/** A list's own `length` when it is a safe integer from 0 to 2^32 - 1, else -1: an accessor or a trap gives -1.
 * @param {unknown} list */
export function ownLength(list) {
  try {
    const entry = isList(list) ? Object.getOwnPropertyDescriptor(list, 'length') : undefined;
    const length = entry !== undefined && Object.hasOwn(entry, 'value') ? entry.value : -1;
    return Number.isSafeInteger(length) && length >= 0 && length <= 0xffffffff ? length : -1;
  } catch {
    return -1;
  }
}

/** A list's own items below its `ownLength`: a hole, an accessor, Array.prototype or a key at or past the length
 * supplies none. @param {unknown} list @returns {{ length: number, items: unknown[] }} */
export function ownList(list) {
  const length = ownLength(list), all = ownItems(list);
  /** @type {unknown[]} */ const items = [];
  for (let i = 0; i < all.length && all[i][0] < length; i++) put(items, i, all[i][1]);
  return { length, items };
}

/** A copy of the value's own data: what cannot be read, a function or a cycle is left out. Only nesting deeper
 * than the stack throws (a RangeError). @template T @param {T} value @param {Set<unknown>} [seen] @returns {T} */
export function copyOwn(value, seen = new Set()) {
  if (typeof value === 'function' || typeof value === 'symbol') return;
  if (value === null || typeof value !== 'object') return value;
  const data = Reflect.apply(setHas, seen, [value]) ? null : ownData(value);
  if (!data) return;
  Reflect.apply(setAdd, seen, [value]);
  const copy = isList(value) ? [] : {};
  const keys = Object.keys(data);
  for (let i = 0; i < keys.length; i++) {
    const kept = copyOwn(data[keys[i]], seen);
    if (kept !== undefined) put(copy, keys[i], kept);
  }
  Reflect.apply(setDelete, seen, [value]);
  return /** @type {any} */ (copy);
}

/** `ownData` of a record, an object that is no list; a list, any other value, or one a trap makes unreadable has
 * none. Reading a key the record lacks never reaches Object.prototype. @param {unknown} value
 * @returns {any} */
export function ownRecord(value) {
  return (value !== null && typeof value === 'object' && !isList(value) && ownData(value)) || ownData(0);
}
