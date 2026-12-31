// A saved field with all that it says: also what the editor doesn't use, which is the document's (doc-fields.js). Only
// plain data is kept, as a saved page holds it: a list an app has made can hold functions, or point back to itself.
const ownKeys = Reflect.ownKeys, define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor;
const isArray = Array.isArray, prototypeOf = Object.getPrototypeOf, hasOwn = Object.hasOwn, isFinite = Number.isFinite;
/** As many values as a page can have (migrate-section-read.js), for the whole list. */
const MAX_VALUES = 250_000, MAX_DEPTH = 100;
const STOP = Object.freeze({ __proto__: null }), BACK = Object.freeze({ __proto__: null });
const apply = Reflect.apply, SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set;
const getTime = Date.prototype.getTime, toText = Date.prototype.toISOString;

/** Defines own data: no setter on a prototype runs. @param {object} on @param {PropertyKey} at
 * @param {unknown} value */
const put = (on, at, value) => define(on, at, /** @type {PropertyDescriptor} */ ({ __proto__: null, value,
  enumerable: true, writable: true, configurable: true }));

/** What stands for an object of a class in a saved page: a date is text there. The others are left out.
 * @param {object} value */
function classValue(value) {
  let time;
  try { time = apply(getTime, value, []); } catch { return undefined; }
  return isFinite(time) ? apply(toText, value, []) : null;
}

/** Reads the fields of one list. `read` gives a value's own data, each part once.
 * @param {(value: unknown, key: string) => unknown} read */
export function wholeFields(read, saving = false) {
  let left = MAX_VALUES;
  /** Each object is copied once, and counts as much each place it stands: it's saved in all of them.
   * Null for one that has no end, or is too large. @type {Map<object, { out: unknown, size: number } | null>} */
  const copied = new SavedMap();
  /** A copy of plain data. A date is text, as when it is saved. A function, a class's own object and the like are left
   * out; in a list their place is null. `above` holds the values this one stands in: one that comes again there has no
   * end, and stops the copy. No getter runs. @param {unknown} value @param {unknown[]} above @param {number} depth */
  function copy(value, above, depth) {
    if (--left < 0 || depth > MAX_DEPTH) throw STOP;
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value !== 'object') return typeof value === 'number' && isFinite(value) ? value : undefined;
    for (let i = 0; i < depth; i++) if (above[i] === value) throw BACK;
    const had = apply(mapGet, copied, [value]);
    if (had === null) throw BACK;
    if (had) {
      if ((left -= had.size) < 0) throw STOP;
      return had.out;
    }
    const list = isArray(value), kind = prototypeOf(value);
    // Plain objects of another window have that window's Object.prototype.
    if (!list && kind !== null && prototypeOf(kind) !== null) return classValue(value);
    // A list can be long without holding much. It is saved with a null in each empty place.
    if (list && describe(value, 'length')?.value > left) throw STOP;
    put(above, depth, value);
    const before = left;
    const out = list ? [] : {}, keys = ownKeys(value);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], entry = typeof key === 'string' ? describe(value, key) : undefined;
      if (!entry?.enumerable) continue;
      const part = hasOwn(entry, 'value') ? copy(entry.value, above, depth + 1) : undefined;
      if (part !== undefined || list) put(out, key, part ?? null);
    }
    apply(mapSet, copied, [value, { out, size: before - left }]);
    return out;
  }
  /** `value`'s own data in its own order. What is `known` is read already. A key that can't be copied to its end, for
   * a loop, a trap or its size, is left out whole; `saving` refuses one that is too large. A plain value of the field's
   * own, such as `readOnly`, always has room.
   * @param {unknown} value @param {import('./doc-fields.js').FieldData} known
   * @returns {import('./doc-fields.js').DocField} */
  return (value, known) => {
    /** @type {PropertyKey[]} */ let keys = [];
    try { keys = ownKeys(/** @type {object} */ (value)); } catch { /* a trap: what is known is all there is */ }
    const out = {};
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], room = left, given = typeof key === 'string' ? read(value, key) : undefined;
      const inner = given !== null && typeof given === 'object';
      if (!inner) left = 1;
      try {
        const got = copy(given, [value], 1);
        if (got !== undefined) put(out, key, got);
        if (!inner) left = room;
      } catch (error) {
        // A stored page can't hold a loop, so only a limit can cost it something it has.
        if (saving && error === STOP)
          throw new Error('This editor can’t copy all the field data. It is too big, or its lists go too deep.');
        left = room;
        if (inner) apply(mapSet, copied, [given, null]);
      }
    }
    put(out, 'name', known.name);
    put(out, 'title', known.title);
    put(out, 'type', known.type);
    return /** @type {import('./doc-fields.js').DocField} */ (out);
  };
}
