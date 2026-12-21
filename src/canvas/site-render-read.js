// What site-render.js reads from a site, its options and the answers of the modules it calls, as own data with
// every built-in taken at module load: each field is described once, no getter or prototype member supplies a value,
// a proxy that throws or is revoked reads as unset, and every list it builds is dense, defined index by index so no
// setter on Array.prototype runs.
const apply = Reflect.apply, construct = Reflect.construct, define = Reflect.defineProperty;
const describe = Reflect.getOwnPropertyDescriptor, hasOwn = Object.hasOwn, ListOf = Array, SavedMap = Map;
/** A list of `length` holes, each to be defined. @param {number} length @returns {never[]} */
const listOf = (length) => /** @type {never[]} */ (construct(ListOf, [length]));
const mapGet = Map.prototype.get, mapHas = Map.prototype.has, mapSet = Map.prototype.set;
/** The most items one list may hold: a longer one, such as a fake `length: 0xffffffff`, reads as empty, so no call
 * walks more than this many indexes per list. */
export const MOST_ITEMS = 1 << 20;

/** `value`'s own data property `key`, described once, or undefined: no getter runs, nothing comes from a prototype,
 * and a trap that throws reads as none without the thrown value being touched. @param {unknown} value
 * @param {string} key @returns {unknown} */
export function own(value, key) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
  try {
    const entry = apply(describe, undefined, [value, key]);
    return entry !== undefined && apply(hasOwn, undefined, [entry, 'value']) ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** Defines `value` at `key` as plain data, so no prototype setter runs. @param {object} target
 * @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** The own length of a list this module was handed by another one, else 0; over MOST_ITEMS reads as 0.
 * @param {unknown} list */
export function sizeOf(list) {
  const length = own(list, 'length');
  return typeof length === 'number' && length >= 0 && length <= MOST_ITEMS && length % 1 === 0 ? length : 0;
}

/** One dense list of the items of every list in `lists`, each read once by own length and own index.
 * @param {unknown[]} lists @returns {unknown[]} */
export function joined(lists) {
  let length = 0;
  /** @type {number[]} */ const sizes = listOf(lists.length);
  for (let i = 0; i < lists.length; i++) {
    put(sizes, i, sizeOf(lists[i]));
    length += sizes[i];
  }
  const out = listOf(length);
  for (let i = 0, at = 0; i < lists.length; i++) {
    for (let j = 0; j < sizes[i]; j++) put(out, at++, own(lists[i], `${j}`));
  }
  return out;
}

/** A dense list of what `pick` keeps from `list`, or makes of each item: undefined drops it. @template T
 * @param {unknown} list @param {(item: unknown, at: number) => T | undefined} pick @returns {T[]} */
export function picked(list, pick) {
  const length = sizeOf(list);
  /** @type {T[]} */ const kept = listOf(length);
  let count = 0;
  for (let i = 0; i < length; i++) {
    const value = pick(own(list, `${i}`), i);
    if (value !== undefined) put(kept, count++, value);
  }
  /** @type {T[]} */ const out = listOf(count);
  for (let i = 0; i < count; i++) put(out, i, kept[i]);
  return out;
}

/** A map of `key` to `value` through Map's own methods, taken at load. */
export function savedMap() {
  const map = construct(SavedMap, []);
  return {
    get: (/** @type {unknown} */ key) => apply(mapGet, map, [key]),
    has: (/** @type {unknown} */ key) => apply(mapHas, map, [key]) === true,
    set: (/** @type {unknown} */ key, /** @type {unknown} */ value) => { apply(mapSet, map, [key, value]); },
  };
}

/** Whether `value` holds `key` as its own property, through the saved Object.hasOwn; a trap that throws holds none.
 * @param {unknown} value @param {string} key */
export function holds(value, key) {
  if (value === null || typeof value !== 'object') return false;
  try {
    return apply(hasOwn, undefined, [value, key]) === true;
  } catch {
    return false;
  }
}
