// What grid.js reads from a section and a render state, as own data with every built-in taken at load. A value is
// copied once per call: each object's own keys are listed once and each key described once, so no getter, prototype
// member or trap supplies a value, a list's own length is read once, and a shared or cyclic object stays one copy.
// Records are copied onto RECORD, a frozen prototype with no string key that converts to text as a plain object does,
// so no polluted member is reached and a record used as text never throws. Lists stay lists with an own value at every
// index (a hole is undefined).
// An object a trap makes unreadable, or a list with no own whole length, copies as no value.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedString = String, SavedBoolean = Boolean, SavedMap = Map, SavedSet = Set, SavedWeakMap = WeakMap;
const { apply, construct, defineProperty: define, getOwnPropertyDescriptor: describe, ownKeys } = SavedReflect;
const { create, hasOwn, values: valuesOf } = SavedObject, isArray = SavedArray.isArray;
const { isInteger, isSafeInteger } = SavedNumber, most = Math.max;
const { get: mapGet, set: mapSet, has: mapHas } = SavedMap.prototype, { has: setHas, add: setAdd } = SavedSet.prototype;
const { get: weakGet, set: weakSet } = SavedWeakMap.prototype;

/** The prototype of every copied record: no string key, and '[object Object]' as text, as Object.prototype gives. */
const RECORD = SavedObject.freeze(create(null, { [Symbol.toPrimitive]: { value: () => '[object Object]' } }));

/** Saved built-ins grid.js calls, so a page that replaces one later changes nothing it draws. */
export const saved = SavedObject.freeze({ __proto__: null, apply, valuesOf, isInteger, most, toText: SavedString,
  truthy: SavedBoolean, newSet: () => construct(SavedSet, []), setHas, setAdd,
  newWeakMap: () => construct(SavedWeakMap, []), weakGet, weakSet });

/** Defines `value` at `key` as plain data: no prototype setter runs and an inherited `get` cannot make it mixed.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** @param {unknown} value @returns {value is object} */
const isObject = (value) => value !== null && typeof value === 'object';

/** The own descriptor at `key`, or undefined when there is none or a trap throws. @param {object} value
 * @param {PropertyKey} key @returns {PropertyDescriptor | undefined} */
function entryOf(value, key) {
  try {
    return apply(describe, undefined, [value, key]);
  } catch {
    return undefined;
  }
}

/** The own data value at `key`, described once, enumerable unless asked otherwise; else undefined.
 * @param {unknown} value @param {PropertyKey} key @param {boolean} [enumerable] @returns {unknown} */
export function field(value, key, enumerable = true) {
  if (!isObject(value)) return undefined;
  const entry = entryOf(value, key);
  return entry !== undefined && apply(hasOwn, undefined, [entry, 'value'])
    && (!enumerable || entry.enumerable === true) ? entry.value : undefined;
}

/** Array.isArray, but a revoked proxy is no list. @param {unknown} value */
function isList(value) {
  try {
    return apply(isArray, undefined, [value]);
  } catch {
    return false;
  }
}

/** A list's own length when it is a safe whole number from 0 to 2^32 - 1, else -1. @param {unknown} list */
export function lengthOf(list) {
  const length = isList(list) ? field(list, 'length', false) : -1;
  return apply(isSafeInteger, undefined, [length]) && /** @type {number} */ (length) >= 0
    && /** @type {number} */ (length) <= 0xffffffff ? /** @type {number} */ (length) : -1;
}

/**
 * A copy of `value` made of own data only, read once per object and key. Functions and symbol keys are not data.
 * Objects are walked with a queue of their own, so no nesting depth overflows the stack.
 * @param {unknown} value @returns {unknown}
 */
export function copyOf(value) {
  /** @type {Map<object, unknown>} */ const copies = construct(SavedMap, []);
  /** @type {{ from: object, to: object, keys: (string | symbol)[] | null, length: number }[]} */ const queue = [];
  /** @param {unknown} item @returns {unknown} */
  function shell(item) {
    if (typeof item === 'function') return undefined;
    if (!isObject(item)) return item;
    const known = apply(mapGet, copies, [item]);
    if (known !== undefined || apply(mapHas, copies, [item])) return known;
    const list = isList(item), length = list ? lengthOf(item) : -1;
    /** @type {(string | symbol)[] | null} */ let keys = null;
    if (!list) {
      try {
        keys = apply(ownKeys, undefined, [item]);
      } catch {
        keys = null;
      }
    }
    const to = list && length >= 0 ? [] : !list && keys !== null ? apply(create, undefined, [RECORD]) : undefined;
    apply(mapSet, copies, [item, to]);
    if (to !== undefined) put(queue, queue.length, { from: item, to, keys, length });
    return to;
  }
  const root = shell(value);
  for (let q = 0; q < queue.length; q++) {
    const { from, to, keys, length } = queue[q];
    if (keys === null) {
      for (let i = 0; i < length; i++) put(to, i, shell(field(from, `${i}`)));
      continue;
    }
    for (let k = 0; k < keys.length; k++) {
      const key = keys[k], entry = typeof key === 'string' ? entryOf(from, key) : undefined;
      if (entry !== undefined && entry.enumerable === true && apply(hasOwn, undefined, [entry, 'value'])) {
        put(to, key, shell(entry.value));
      }
    }
  }
  return root;
}

/** The ids in a copied list that are strings, as a record with no prototype. @param {unknown} list */
export function idsOf(list) {
  /** @type {Record<string, true>} */ const ids = apply(create, undefined, [null]);
  const length = lengthOf(list);
  for (let i = 0; i < length; i++) {
    const id = field(list, `${i}`);
    if (typeof id === 'string') put(ids, id, true);
  }
  return ids;
}

/** Whether `id` is in a copied list. @param {unknown} list @param {string} id */
export function listHas(list, id) {
  const length = lengthOf(list);
  for (let i = 0; i < length; i++) if (field(list, `${i}`) === id) return true;
  return false;
}

/** The larger of two numbers, through the saved Math.max. @param {number} a @param {number} b */
export const larger = (a, b) => apply(most, undefined, [a, b]);

/** An action, button or link block, as reader-words.js says, with no live Array member deciding it.
 * @param {unknown} block */
export function isAction(block) {
  const type = field(block, 'type');
  return type === 'action' || type === 'button' || type === 'link';
}

/** A key or id read as text: a string as it is, a number as String writes it, anything else as ''.
 * @param {unknown} value */
export const textOf = (value) => typeof value === 'string' ? value
  : typeof value === 'number' ? SavedString(value) : '';

/** A frame's column count when it is a whole number from 1, else 0. @param {unknown} frame */
export function colsOf(frame) {
  const cols = field(frame, 'cols');
  const whole = apply(isSafeInteger, undefined, [cols]) && /** @type {number} */ (cols) >= 1;
  return whole ? /** @type {number} */ (cols) : 0;
}
