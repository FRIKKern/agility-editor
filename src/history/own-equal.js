// Value equality over own data, for points a caller may hand back as proxies.
import { isDataRecord } from '../model/intent.js';
import { isList } from '../model/own-data.js';

/** A list's own length, checked before any use; -1 for no list or one a trap hides. @param {unknown} list */
function ownLength(list) {
  try {
    const length = isList(list) ? Reflect.getOwnPropertyDescriptor(list, 'length')?.value : -1;
    return Number.isSafeInteger(length) && length >= 0 && length <= 0xffffffff ? length : -1;
  } catch {
    return -1;
  }
}

/** Own enumerable data by the keys `keep` takes, with no prototype; null when a trap throws or a kept key is an
 * accessor, which never runs. @param {any} value @param {(key: string) => boolean} keep */
function readOwn(value, keep) {
  /** @type {Record<string, unknown>} */ const data = Object.create(null);
  try {
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string' || !keep(key)) continue;
      const entry = Reflect.getOwnPropertyDescriptor(value, key);
      if (entry && !Object.hasOwn(entry, 'value')) return null;
      if (entry?.enumerable) data[key] = entry.value;
    }
    return data;
  } catch {
    return null;
  }
}

/** Whether `a` is the same primitive as `b`, or plain JSON-shaped data equal to it, read by own enumerable data only,
 * so no accessor runs and Object.prototype or Array.prototype never supplies a value. A list is its own length and
 * the own items below it: a hole differs from any item, and a spoofed length costs nothing. An object is read even
 * when it is `b` itself, so one holding an own accessor, or one a trap makes unreadable, equals nothing, not even
 * itself. Only nesting deeper than the stack throws (a RangeError).
 * @param {unknown} a @param {unknown} b @returns {boolean} */
export function sameOwnData(a, b) {
  if (a === b && (a === null || (typeof a !== 'object' && typeof a !== 'function'))) return true;
  const length = ownLength(a);
  let record = false;
  try {
    record = length < 0 && isDataRecord(a) && isDataRecord(b);
  } catch {
    // a getPrototypeOf trap threw: no record
  }
  if (!(record || (length >= 0 && length === ownLength(b)))) return false;
  const keep = (/** @type {string} */ key) => record || (/^(0|[1-9]\d*)$/.test(key) && Number(key) < length);
  const x = readOwn(a, keep), y = readOwn(b, keep);
  if (!x || !y) return false;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length &&
    keys.every((key) => Object.hasOwn(y, key) && sameOwnData(x[key], y[key]));
}
