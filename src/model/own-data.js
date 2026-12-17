// Own-data readers for stored values that may be proxies: each reads own enumerable data properties only, runs no
// accessor, never reaches a prototype, and never throws what a trap throws.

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
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string') continue;
      const entry = Object.getOwnPropertyDescriptor(value, key);
      if (entry?.enumerable && Object.hasOwn(entry, 'value')) data[key] = entry.value;
    }
    return data;
  } catch {
    return null;
  }
}

/** A list's own items by index: holes, accessors and Array.prototype never supply one. @param {unknown} list
 * @returns {[number, unknown][]} */
export function ownItems(list) {
  const data = isList(list) ? ownData(list) : null;
  if (!data) return [];
  const items = Object.keys(data).filter((key) => /^(0|[1-9]\d*)$/.test(key));
  return items.map((key) => /** @type {[number, unknown]} */ ([Number(key), data[key]])).sort(([a], [b]) => a - b);
}

/** A list's own `length` when it is a safe integer from 0 to 2^32 - 1, else -1: an accessor or a trap gives -1.
 * @param {unknown} list */
export function ownLength(list) {
  try {
    const length = isList(list) ? Object.getOwnPropertyDescriptor(list, 'length')?.value : -1;
    return Number.isSafeInteger(length) && length >= 0 && length <= 0xffffffff ? length : -1;
  } catch {
    return -1;
  }
}

/** A list's own items below its `ownLength`: a hole, an accessor, Array.prototype or a key at or past the length
 * supplies none. @param {unknown} list @returns {{ length: number, items: unknown[] }} */
export function ownList(list) {
  const length = ownLength(list);
  return { length, items: ownItems(list).filter(([index]) => index < length).map(([, item]) => item) };
}

/** A copy of the value's own data: what cannot be read, a function or a cycle is left out. Only nesting deeper
 * than the stack throws (a RangeError). @template T @param {T} value @param {Set<unknown>} [seen] @returns {T} */
export function copyOwn(value, seen = new Set()) {
  if (typeof value === 'function' || typeof value === 'symbol') return;
  if (value === null || typeof value !== 'object') return value;
  const data = seen.has(value) ? null : ownData(value);
  if (!data) return;
  seen.add(value);
  const copy = isList(value) ? [] : {};
  for (const [key, item] of Object.entries(data)) {
    const kept = copyOwn(item, seen);
    // Defined, not assigned, so a key named __proto__ stays data.
    if (kept !== undefined) {
      Object.defineProperty(copy, key, { value: kept, enumerable: true, writable: true, configurable: true });
    }
  }
  seen.delete(value);
  return /** @type {any} */ (copy);
}

/** `ownData` of a record, an object that is no list; a list, any other value, or one a trap makes unreadable has
 * none. Reading a key the record lacks never reaches Object.prototype. @param {unknown} value
 * @returns {any} */
export function ownRecord(value) {
  return (value !== null && typeof value === 'object' && !isList(value) && ownData(value)) || ownData(0);
}
