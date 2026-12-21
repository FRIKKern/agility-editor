// What publish-checklist.js reads from its caller, as own data, with every built-in taken at load. One reader per
// call keeps one WeakMap: an object's prototype, list-ness and own keys are each read once, when the checklist first
// needs them, and each own key described once into a null-prototype record; a trap that throws is remembered too.
// So the input, its reports, their evidence and findings show one face per call. Reads are memoised, copies are
// not: a shared subtree is copied, and its depth and cycles checked, each time it is met, as copyData in
// model/intent.js does, and every visit and own key, a memo hit included, is charged to the call's own budget.
// A function, a callable proxy included, is never read: no trap of it runs.
const SavedReflect = Reflect, SavedTypeError = TypeError, SavedWeakMap = WeakMap;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, isArray = Array.isArray, hasOwn = Object.hasOwn;
const create = Object.create, isFinite = Number.isFinite, isInteger = Number.isInteger, sort = Array.prototype.sort;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const OBJECT = Object.prototype, ARRAY = Array.prototype, trim = String.prototype.trim;

/** How many values and own keys one call may read, memo hits included. */
export const STEPS = 1000000;
/** How many objects may enclose a copied value. */
export const DEPTH = 256;
const MAX_LENGTH = 0xffffffff, UNREAD = { __proto__: null }, FAILED = { __proto__: null };
const UNREADABLE = 'cannot be read as JSON data';

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}
/** @template T @param {T[]} list @param {T} value */
export const append = (list, value) => put(list, list.length, value);

/** @typedef {{ __proto__: null, value: unknown, data: boolean, enumerable: boolean }} Slot */
// No own descriptor at all: told apart from an own `{ value: undefined }`.
/** @type {Slot} */ const MISSING = { __proto__: null, value: undefined, data: false, enumerable: false };
// A descriptor whose trap threw, remembered.
/** @type {Slot} */ const BROKEN = { __proto__: null, value: undefined, data: false, enumerable: false };
/** @typedef {{ __proto__?: null, list: unknown, proto: unknown, keys: unknown,
 *   slots: Record<string, Slot> }} Shape */
/** @typedef {(path: string, message: string) => never} Invalid */
/** @typedef {ReturnType<typeof reader>} Reader */

/** A canonical array index below `length`, else -1. @param {PropertyKey} key @param {number} length */
function indexIn(key, length) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < length && `${index}` === key ? index : -1;
}

/** The reader for one call. Each read throws a fresh TypeError when a trap throws, never what the trap threw, and
 * the call's own stop when it is past STEPS; the checklist's catches turn either into its finding. */
export function reader() {
  /** @type {WeakMap<object, Shape>} */ const shapes = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, boolean>} */ const open = construct(SavedWeakMap, []);
  // This call's budget and its stop: charged outside every trap's try, so no catch of ours around a trap meets it.
  const budget = { __proto__: null, steps: 0, stop: construct(SavedTypeError, ['the input is over STEPS reads']) };

  /** @param {number} count */
  function charge(count) {
    budget.steps += count;
    if (budget.steps > STEPS) throw budget.stop;
  }
  /** @param {object} value @returns {Shape} */
  function shapeOf(value) {
    let shape = apply(weakGet, shapes, [value]);
    if (shape === undefined) {
      shape = { __proto__: null, list: UNREAD, proto: UNREAD, keys: UNREAD, slots: create(null) };
      apply(weakSet, shapes, [value, shape]);
    }
    return shape;
  }
  /** One read of `name`; a trap that throws is remembered as FAILED, so it is never asked again this call.
   * @param {object} value @param {'list' | 'proto' | 'keys'} name @param {Function} read */
  function once(value, name, read) {
    const shape = shapeOf(value);
    if (shape[name] === UNREAD) {
      shape[name] = FAILED;
      try {
        shape[name] = apply(read, undefined, [value]);
      } catch {
        shape[name] = FAILED;
      }
    }
    if (shape[name] === FAILED) throw construct(SavedTypeError, [UNREADABLE]);
    return shape[name];
  }
  /** @param {object} value */
  const listed = (value) => once(value, 'list', isArray) === true;
  /** @param {object} value */
  const proto = (value) => once(value, 'proto', protoOf);
  /** @param {object} value @returns {PropertyKey[]} */
  function keysOf(value) {
    const keys = /** @type {PropertyKey[]} */ (once(value, 'keys', ownKeys));
    charge(keys.length);
    return keys;
  }
  /** @param {object} value @param {string} key @returns {Slot} */
  function slot(value, key) {
    const slots = shapeOf(value).slots;
    if (!apply(hasOwn, undefined, [slots, key])) {
      /** @type {Slot} */ let read = BROKEN;
      try {
        const entry = apply(describe, undefined, [value, key]);
        const data = entry !== undefined && apply(hasOwn, undefined, [entry, 'value']);
        read = entry === undefined ? MISSING
          : { __proto__: null, value: data ? entry.value : undefined, data, enumerable: entry.enumerable === true };
      } catch {
        read = BROKEN;
      }
      put(slots, key, read);
    }
    if (slots[key] === BROKEN) throw construct(SavedTypeError, [UNREADABLE]);
    return slots[key];
  }
  /** @param {unknown} value @returns {value is object} */
  const object = (value) => value !== null && typeof value === 'object';
  /** A list's length when `length` is an integer data property in range and every other own key is an exact
   * index below it, one each, else -1: read before an item is described.
   * @param {object} value @param {PropertyKey[]} keys */
  function lengthOf(value, keys) {
    let named = false;
    for (let i = 0; i < keys.length; i++) if (keys[i] === 'length') named = true;
    const read = named ? slot(value, 'length') : MISSING;
    const length = read.data && typeof read.value === 'number' ? read.value : -1;
    if (!apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH || keys.length !== length + 1) {
      return -1;
    }
    for (let i = 0; i < keys.length; i++) if (keys[i] !== 'length' && indexIn(keys[i], length) < 0) return -1;
    return length;
  }

  /** @param {unknown} value @param {string} path @param {Invalid} invalid @param {number} depth @returns {unknown} */
  function copy(value, path, invalid, depth) {
    charge(1);
    // Past DEPTH is refused on the value's own visit: an empty record or list may sit at DEPTH, as a string may.
    if (depth > DEPTH) invalid(path, `expected JSON data at most ${DEPTH} deep`);
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number' && apply(isFinite, undefined, [value])) return value === 0 ? 0 : value;
    if (!object(value)) return invalid(path, 'expected acyclic JSON data');
    const list = listed(value), from = proto(value);
    if (!(list ? from === ARRAY : from === OBJECT || from === null) || apply(weakGet, open, [value]) === true) {
      invalid(path, 'expected acyclic JSON data');
    }
    const keys = keysOf(value);
    /** @type {string[]} */ const names = [];
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') invalid(path, 'expected string keys');
      put(names, i, key);
    }
    let length = 0;
    if (list) {
      length = lengthOf(value, keys);
      if (length < 0) invalid(path, 'expected a dense list');
    } else {
      apply(sort, names, [(/** @type {string} */ a, /** @type {string} */ b) => a < b ? -1 : a > b ? 1 : 0]);
    }
    apply(weakSet, open, [value, true]);
    /** @type {Record<string, unknown> | unknown[]} */ const to = list ? [] : create(null);
    for (let i = 0; i < (list ? length : names.length); i++) {
      const key = list ? `${i}` : names[i], read = slot(value, key);
      if (read === MISSING || !read.enumerable || !read.data) invalid(path, 'expected enumerable data properties');
      put(to, key, copy(read.value, `${path}.${key}`, invalid, depth + 1));
    }
    apply(weakSet, open, [value, false]);
    return to;
  }

  return {
    /** The own data value at `key` of an object, else undefined: no getter runs and no prototype lends a value.
     * @param {unknown} value @param {string} key */
    own(value, key) {
      charge(1);
      if (!object(value)) return undefined;
      const read = slot(value, key);
      return read.data ? read.value : undefined;
    },
    /** Whether an object has an own descriptor at `key`, data or accessor.
     * @param {unknown} value @param {string} key */
    has(value, key) {
      charge(1);
      return object(value) && slot(value, key) !== MISSING;
    },
    /** An object's own keys, read once. @param {object} value */
    keys(value) {
      charge(1);
      return keysOf(value);
    },
    /** Whether `value` is a record with no prototype or Object.prototype. @param {unknown} value */
    record(value) {
      charge(1);
      if (!object(value)) return false;
      const from = proto(value);
      return from === OBJECT || from === null;
    },
    /** A list's own data items, its keys and length checked before an item is described; null for no list.
     * @param {unknown} value @returns {unknown[] | null} */
    items(value) {
      charge(1);
      if (!object(value) || !listed(value)) return null;
      const length = lengthOf(value, keysOf(value));
      if (length < 0) throw construct(SavedTypeError, ['expected a dense list']);
      /** @type {unknown[]} */ const out = [];
      for (let i = 0; i < length; i++) {
        charge(1);
        const read = slot(value, `${i}`);
        if (read === MISSING || !read.data || !read.enumerable) {
          throw construct(SavedTypeError, ['expected data items']);
        }
        append(out, read.value);
      }
      return out;
    },
    /** Array.isArray, read once. @param {unknown} value */
    list(value) {
      charge(1);
      return object(value) && listed(value);
    },
    /** A copy of `value` as JSON data, records on a null prototype, refused through `invalid` at its path.
     * @param {unknown} value @param {string} path @param {Invalid} invalid */
    copy: (value, path, invalid) => copy(value, path, invalid, 0),
  };
}

/** @typedef {Readonly<{ code: string, path: string, message: string }>} Finding */

/** @param {unknown} value */
export const nonempty = (value) => typeof value === 'string' && apply(trim, value, []).length > 0;
/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => value !== null && typeof value === 'object';

/** @param {string} code @param {string} path @param {string} message @returns {Finding} */
export function finding(code, path, message) {
  return { code, path, message };
}

/** @param {string} path @param {string} message @returns {never} */
export function invalid(path, message) {
  throw construct(SavedTypeError, [`${path}: ${message}`]);
}

/** Text as a template writes our copy: a list joins its items, a record is [object Object], and no member runs.
 * @param {unknown} value @returns {string} */
export function text(value) {
  if (!isObject(value)) return `${value}`;
  if (!apply(isArray, undefined, [value])) return '[object Object]';
  const list = /** @type {unknown[]} */ (/** @type {unknown} */ (value));
  let out = '';
  for (let i = 0; i < list.length; i++) out += `${i ? ',' : ''}${list[i] == null ? '' : text(list[i])}`;
  return out;
}
