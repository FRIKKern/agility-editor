// Value equality over own data, for points a caller may hand back as proxies.
import { isDataRecord } from '../model/intent.js';
import { isList, ownData } from '../model/own-data.js';

/** A list's own length, checked before any use; -1 for no list or one a trap hides. @param {unknown} list */
function ownLength(list) {
  try {
    const length = isList(list) ? Reflect.getOwnPropertyDescriptor(list, 'length')?.value : -1;
    return Number.isSafeInteger(length) && length >= 0 && length <= 0xffffffff ? length : -1;
  } catch {
    return -1;
  }
}

/** Whether `a` is `b` or plain JSON-shaped data equal to it, read by own enumerable data only, so no accessor runs
 * and Object.prototype or Array.prototype never supplies a value. A list is its own length and the own items below
 * it: a hole differs from any item, and a spoofed length costs nothing. What a trap makes unreadable equals nothing
 * but itself. Only nesting deeper than the stack throws (a RangeError). @param {unknown} a @param {unknown} b
 * @returns {boolean} */
export function sameOwnData(a, b) {
  if (a === b) return true;
  const length = ownLength(a), x = ownData(a), y = ownData(b);
  let record = false;
  try {
    record = length < 0 && isDataRecord(a) && isDataRecord(b);
  } catch {
    // a getPrototypeOf trap threw: no record
  }
  if (!x || !y || !(record || (length >= 0 && length === ownLength(b)))) return false;
  const keep = (/** @type {string} */ key) => record || (/^(0|[1-9]\d*)$/.test(key) && Number(key) < length);
  const keys = Object.keys(x).filter(keep);
  return keys.length === Object.keys(y).filter(keep).length &&
    keys.every((key) => Object.hasOwn(y, key) && sameOwnData(x[key], y[key]));
}
