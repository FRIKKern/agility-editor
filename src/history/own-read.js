// Own-data reads for what callers hand the history: options, snapshots, their entries and their lists. Each value is
// read once by its own enumerable data properties: no getter or proxy trap result reaches the history, a key the
// value lacks never comes from Object.prototype, and a hole in a list never comes from Array.prototype. What a trap
// makes unreadable, an own accessor among them, is UNREADABLE, which the caller refuses.
// The built-ins it leans on are taken at load and called through apply, lists are walked by index and filled by
// definition, so a page that later replaces a Reflect, Object, Array, Number, RegExp or String member, the array
// iterator, or plants an index or descriptor field on a prototype, changes nothing read.

/** What a value could not be read as. */
export const UNREADABLE = Symbol('unreadable');

const apply = Reflect.apply, { ownKeys, getOwnPropertyDescriptor: describe, defineProperty: define } = Reflect;
const { create, hasOwn } = Object, { isArray } = Array, { isSafeInteger } = Number;
const charCodeAt = String.prototype.charCodeAt;

/** @param {object} value @param {PropertyKey} key */
const own = (value, key) => apply(describe, undefined, [value, key]);

/** Whether a descriptor holds a value: an accessor has no own 'value', and Object.prototype never lends one.
 * @param {PropertyDescriptor} entry */
const holdsValue = (entry) => apply(hasOwn, undefined, [entry, 'value']);

/** Sets `list[index]` by definition, so an index setter on Array.prototype never runs.
 * @param {unknown[]} list @param {number} index @param {unknown} value */
function put(list, index, value) {
  apply(define, undefined, [list, index, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** The index a key names below `length`, or -1. Only a canonical index counts: '0', or digits without a leading
 * zero; '01', '+1', '1e0', ' 1' and every symbol are no index. @param {PropertyKey} key @param {number} length */
function indexOf(key, length) {
  if (typeof key !== 'string') return -1;
  const size = key.length;
  if (size === 0 || size > 10 || (size > 1 && apply(charCodeAt, key, [0]) === 48)) return -1;
  let index = 0;
  for (let i = 0; i < size; i++) {
    const digit = apply(charCodeAt, key, [i]) - 48;
    if (digit < 0 || digit > 9) return -1;
    index = index * 10 + digit;
  }
  return index < length ? index : -1;
}

/**
 * A record's own enumerable data, in an object with no prototype. A list, a primitive or null is no record;
 * undefined is an empty one, so an omitted options bag reads as no options.
 * @param {unknown} value @returns {Record<string, unknown> | typeof UNREADABLE}
 */
export function ownRecord(value) {
  /** @type {Record<string, unknown>} */ const data = apply(create, undefined, [null]);
  if (value === undefined) return data;
  try {
    if (value === null || typeof value !== 'object' || apply(isArray, undefined, [value])) return UNREADABLE;
    /** @type {PropertyKey[]} */ const keys = apply(ownKeys, undefined, [value]);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], entry = own(value, key);
      if (!entry?.enumerable) continue;
      if (!holdsValue(entry)) return UNREADABLE;
      if (typeof key === 'string') data[key] = entry.value;
    }
    return data;
  } catch {
    return UNREADABLE;
  }
}

/**
 * A dense list's items. Its own length is a data property holding an index count; every own key is 'length' or a
 * canonical index below it, each an enumerable data property, so the work follows the own keys and never a claimed
 * length. A hole, an accessor, a stray key or a trap that throws makes the list UNREADABLE.
 * @param {unknown} value @returns {unknown[] | typeof UNREADABLE}
 */
export function ownList(value) {
  try {
    if (!apply(isArray, undefined, [value])) return UNREADABLE;
    const list = /** @type {unknown[]} */ (value);
    /** @type {PropertyKey[]} */ const keys = apply(ownKeys, undefined, [list]);
    const size = own(list, 'length');
    const length = size && holdsValue(size) ? size.value : undefined;
    // Checked before any arithmetic: a proxy may claim a length that is an object or past every key it has.
    if (typeof length !== 'number' || !apply(isSafeInteger, undefined, [length]) || length < 0 ||
      length > 0xffffffff || keys.length !== length + 1) return UNREADABLE;
    /** @type {unknown[]} */ const items = [];
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (key === 'length') continue;
      const index = indexOf(key, length);
      if (index < 0) return UNREADABLE;
      const entry = own(list, key);
      if (!entry?.enumerable || !holdsValue(entry)) return UNREADABLE;
      put(items, index, entry.value);
    }
    return items;
  } catch {
    return UNREADABLE;
  }
}

/**
 * A selection copied from its own data: a falsy value is none (null). One whose section is no string, or whose ids
 * are not a dense list of strings, is UNREADABLE.
 * @param {unknown} value @returns {{ section: string, ids: string[] } | null | typeof UNREADABLE}
 */
export function ownSelection(value) {
  if (!value) return null;
  const data = ownRecord(value);
  if (data === UNREADABLE || typeof data.section !== 'string') return UNREADABLE;
  const ids = ownList(data.ids);
  if (ids === UNREADABLE) return UNREADABLE;
  for (let i = 0; i < ids.length; i++) if (typeof ids[i] !== 'string') return UNREADABLE;
  return { section: data.section, ids: /** @type {string[]} */ (ids) };
}

/**
 * A list of history entries, each rebuilt from its own string label, nonempty actor, boolean text flag, selections
 * and dense ops. One entry that cannot be read so makes the whole list UNREADABLE.
 * @param {unknown} value @returns {import('./stack.js').Entry[] | typeof UNREADABLE}
 */
export function ownEntries(value) {
  const list = ownList(value);
  if (list === UNREADABLE) return UNREADABLE;
  /** @type {import('./stack.js').Entry[]} */ const entries = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i], data = ownRecord(item ?? null);
    if (data === UNREADABLE) return UNREADABLE;
    const { label, actor, text, of } = data;
    const before = ownSelection(data.before), after = ownSelection(data.after), ops = ownList(data.ops);
    if (typeof label !== 'string' || typeof actor !== 'string' || !actor || typeof text !== 'boolean' ||
      before === UNREADABLE || after === UNREADABLE || ops === UNREADABLE) return UNREADABLE;
    put(entries, i, { label, actor, text, before, after, ops, ...(typeof of === 'symbol' && { of }) });
  }
  return entries;
}
