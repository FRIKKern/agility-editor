// What field-migrate.js reads from its caller, as own data, with every built-in taken at load. One reader per call
// keeps one WeakMap: an object's list-ness, prototype and own keys are read once each, and every own key, symbols,
// non-enumerable keys and a list's length included, is described once into a record with no prototype. A trap that
// throws is remembered, so it is asked once and the call sees one face. Every visit, own key, copy, comparison and
// walk, a memo hit included, is charged to the call's one budget, and a copy is held to a depth. A function, a
// callable proxy included, is refused before a trap of it runs. Copies are records with no prototype; only plain()
// turns them back into ordinary objects for the caller.
import { OpRefused } from './place.js';

const SavedReflect = Reflect, SavedWeakMap = WeakMap, SavedSet = Set, SavedMap = Map;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, isArray = Array.isArray, hasOwn = Object.hasOwn;
const create = Object.create, isInteger = Number.isInteger, isFiniteNumber = Number.isFinite;
const sort = Array.prototype.sort, weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const setHas = SavedSet.prototype.has, setAdd = SavedSet.prototype.add;
const mapGet = SavedMap.prototype.get, mapSet = SavedMap.prototype.set;
const OBJECT = Object.prototype, ARRAY = Array.prototype, CODE = 'migration-data';

/** How many values, own keys, copies and comparisons one call may spend, memo hits counted. */
export const STEPS = 200000;
/** How many objects may hold a copied value. */
export const DEPTH = 64;
const MAX_LENGTH = 0xffffffff, UNREAD = { __proto__: null }, FAILED = { __proto__: null };

/** @param {string} code @param {unknown} path @param {string} [message] @returns {never} */
export function refuse(code, path, message = code) {
  throw new OpRefused(code, message, [{ code, path: /** @type {string} */ (path), message }]);
}
/** Defines `value` at `key` as plain data: no setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}
/** @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);
/** @param {unknown} value @returns {value is object} */
export const isObject = (value) => value !== null && typeof value === 'object';
/** A copied record: an object that is no list. @param {unknown} value @returns {value is Record<string, unknown>} */
export const isRecord = (value) => isObject(value) && !isArray(value);
/** An own value of one of our own objects, never a prototype's. @param {unknown} value @param {PropertyKey} key */
export const own = (value, key) => isObject(value) && hasOwn(value, key) ? value[key] : undefined;
/** @returns {Set<unknown>} */
export const newSet = () => construct(SavedSet, []);
/** @param {Set<unknown>} set @param {unknown} value */
export const inSet = (set, value) => apply(setHas, set, [value]);
/** @param {Set<unknown>} set @param {unknown} value */
export const addTo = (set, value) => apply(setAdd, set, [value]);
/** @returns {Map<unknown, unknown>} */
export const newMap = () => construct(SavedMap, []);
/** @param {Map<unknown, unknown>} map @param {unknown} key */
export const mapAt = (map, key) => apply(mapGet, map, [key]);
/** @param {Map<unknown, unknown>} map @param {unknown} key @param {unknown} value */
export const mapPut = (map, key, value) => apply(mapSet, map, [key, value]);

/** @param {boolean} data */
const blank = (data) => ({ __proto__: null, data, value: undefined, enumerable: false });
const MISSING = blank(false), BROKEN = blank(false);

/** A canonical array index below `length`, else -1. @param {PropertyKey} key @param {number} length */
function indexIn(key, length) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return isInteger(index) && index >= 0 && index < length && `${index}` === key ? index : -1;
}

/** The reader for one public call. */
export function reader() {
  /** @type {WeakMap<object, unknown>} */ const shapes = construct(SavedWeakMap, []);
  const stop = new OpRefused('budget', `the field migration is over ${STEPS} reads`);
  let steps = 0;
  /** Charged outside every trap's try, so no catch of ours meets the stop. @param {number} count */
  function charge(count) {
    steps += count;
    if (steps > STEPS) throw stop;
  }
  /** @param {object} value */
  function shapeOf(value) {
    let shape = apply(weakGet, shapes, [value]);
    if (shape === undefined) {
      shape = { __proto__: null, list: UNREAD, proto: UNREAD, keys: UNREAD, named: null, slots: create(null) };
      apply(weakSet, shapes, [value, shape]);
    }
    return shape;
  }
  /** The memo is asked first, so a proxy revoked after its first read keeps the face it showed.
   * @param {unknown} path @param {object} value @param {'list' | 'proto' | 'keys'} name @param {Function} read */
  function once(path, value, name, read) {
    const shape = shapeOf(value);
    if (shape[name] === UNREAD) {
      shape[name] = FAILED;
      try {
        shape[name] = apply(read, undefined, [value]);
      } catch {
        shape[name] = FAILED;
      }
    }
    if (shape[name] === FAILED) refuse(CODE, path, 'the input cannot be read as data');
    return shape[name];
  }
  /** Own keys, charged by their count before one of them is described. @param {unknown} path @param {object} value
   * @returns {PropertyKey[]} */
  function keysOf(path, value) {
    const keys = once(path, value, 'keys', ownKeys), shape = shapeOf(value);
    charge(keys.length);
    if (shape.named === null) {
      shape.named = newSet();
      for (let i = 0; i < keys.length; i++) addTo(shape.named, keys[i]);
    }
    return keys;
  }
  /** One own descriptor, read once; a key the object does not list is MISSING, never described.
   * @param {unknown} path @param {object} value @param {PropertyKey} key */
  function slotOf(path, value, key) {
    const shape = shapeOf(value);
    if (shape.named === null) keysOf(path, value);
    if (!inSet(shape.named, key)) return MISSING;
    if (!apply(hasOwn, undefined, [shape.slots, key])) {
      let read = BROKEN;
      try {
        const entry = apply(describe, undefined, [value, key]);
        if (entry === undefined) read = MISSING;
        else {
          // Only fields every descriptor owns: an accessor one has no own `value` or `writable` to fall back on.
          read = blank(apply(hasOwn, undefined, [entry, 'value']));
          if (read.data) read.value = entry.value;
          read.enumerable = entry.enumerable === true;
        }
      } catch {
        read = BROKEN;
      }
      put(shape.slots, key, read);
    }
    if (shape.slots[key] === BROKEN) refuse(CODE, path, 'the input cannot be read as data');
    return shape.slots[key];
  }
  /** @param {unknown} value @param {string} path @param {number} depth @param {WeakMap<object, boolean>} open
   * @returns {unknown} */
  function copy(value, path, depth, open) {
    charge(1);
    if (depth > DEPTH) refuse(CODE, path, `the value is nested more than ${DEPTH} deep`);
    const kind = typeof value;
    if (value === null || kind === 'string' || kind === 'boolean') return value;
    if (kind === 'number' && isFiniteNumber(value)) return value === 0 ? 0 : value;
    if (kind !== 'object') refuse(CODE, path, 'expected JSON data');
    const list = once(path, value, 'list', isArray) === true, from = once(path, value, 'proto', protoOf);
    if (!(list ? from === ARRAY : from === OBJECT || from === null) || apply(weakGet, open, [value]) === true) {
      refuse(CODE, path, 'expected acyclic JSON data');
    }
    const keys = keysOf(path, value), slots = [];
    // Every own key is described, symbols, hidden keys and a list's length too, before one is judged.
    for (let i = 0; i < keys.length; i++) {
      charge(1);
      append(slots, slotOf(path, value, keys[i]));
    }
    let length = list ? -1 : keys.length;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], read = slots[i];
      if (typeof key === 'symbol') refuse(CODE, path, 'expected string keys');
      if (list && key === 'length') {
        // A length is held to the depth a child is, so an empty list past DEPTH - 1 is refused as deep.
        charge(1);
        if (depth + 1 > DEPTH) refuse(CODE, path, `the value is nested more than ${DEPTH} deep`);
        length = read.data && typeof read.value === 'number' ? read.value : -1;
      }
      else if (!read.data || !read.enumerable) refuse(CODE, path, 'expected enumerable data properties');
    }
    if (list && (!isInteger(length) || length < 0 || length > MAX_LENGTH || keys.length !== length + 1)) {
      refuse(CODE, path, 'expected a dense list');
    }
    apply(weakSet, open, [value, true]);
    const to = list ? [] : create(null);
    for (let i = 0; i < keys.length; i++) {
      const key = /** @type {string} */ (keys[i]);
      if (list && key === 'length') continue;
      if (list && indexIn(key, length) < 0) refuse(CODE, path, 'expected a dense list');
      put(to, key, copy(slots[i].value, list ? `${path}[${key}]` : `${path}.${key}`, depth + 1, open));
    }
    apply(weakSet, open, [value, false]);
    return to;
  }
  /** Our own data `value`, deep, each object built by `record`; its type is the JSON data copyData gave before.
   * @param {() => object} record */
  function rebuild(value, record) {
    charge(1);
    if (!isObject(value)) return value;
    const list = isArray(value), keys = ownKeys(value), to = list ? [] : record();
    charge(keys.length);
    for (let i = 0; i < keys.length; i++) {
      if (!list || keys[i] !== 'length') put(to, keys[i], rebuild(value[keys[i]], record));
    }
    return to;
  }
  /** @param {unknown} a @param {unknown} b @returns {boolean} */
  function same(a, b) {
    charge(1);
    if (!isObject(a) || !isObject(b)) return a === b;
    if (isArray(a) !== isArray(b)) return false;
    const keys = ownKeys(a), other = ownKeys(b);
    charge(keys.length);
    if (keys.length !== other.length) return false;
    for (let i = 0; i < keys.length; i++) if (!hasOwn(b, keys[i]) || !same(a[keys[i]], b[keys[i]])) return false;
    return true;
  }

  return {
    charge,
    /** A copy of a caller's `value` as data. @param {unknown} value @param {string} path */
    copy: (value, path) => copy(value, path, 0, construct(SavedWeakMap, [])),
    /** A caller object's own keys, charged. @param {string} code @param {object} value */
    keys: (code, value) => (charge(1), keysOf(code, value)),
    /** A caller object's own data value at `key`, a symbol key included; an accessor is refused, a function is
     * never read. @param {string} code @param {unknown} value @param {PropertyKey} key */
    read(code, value, key) {
      charge(1);
      if (!isObject(value)) refuse(code, code);
      const slot = slotOf(code, value, key);
      if (slot !== MISSING && !slot.data) refuse(code, code);
      return slot.value;
    },
    clone: (value) => rebuild(value, () => create(null)),
    /** Our data as ordinary objects for the caller. */
    plain: (value) => rebuild(value, () => ({})),
    same,
    /** A sorted copy of strings, each comparison charged. @param {string[]} list */
    sorted(list) {
      const out = [];
      for (let i = 0; i < list.length; i++) append(out, list[i]);
      charge(out.length);
      return apply(sort, out, [(/** @type {string} */ a, /** @type {string} */ b) => {
        charge(1);
        return a < b ? -1 : a > b ? 1 : 0;
      }]);
    },
    /** The first index of `value` in our own list, or -1. @param {unknown[]} list @param {unknown} value */
    find(list, value) {
      for (let i = 0; i < list.length; i++) {
        charge(1);
        if (list[i] === value) return i;
      }
      return -1;
    },
  };
}
/** @typedef {ReturnType<typeof reader>} Reader */
