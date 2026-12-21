// What binding.js reads from its caller, as own data, with every built-in taken at load. One reader per call keeps
// one WeakMap: an object's prototype, list-ness and own keys are each read once, when the op first needs them, and
// each own key described once into a record with no prototype; a trap that throws is remembered too, so the state
// and op show one face per call. Every visit and own key, a memo hit included, is charged to the call's own budget,
// a copy is held to a depth, and a list's length and keys are checked before an item is described. A function, a
// callable proxy included, is never read: no trap of it runs.
import { OpRefused } from './place.js';

const SavedReflect = Reflect, SavedWeakMap = WeakMap;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, isArray = Array.isArray, hasOwn = Object.hasOwn;
const create = Object.create, isInteger = Number.isInteger;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const OBJECT = Object.prototype, ARRAY = Array.prototype;

/** How many values and own keys one call may read, memo hits included. */
export const STEPS = 100000;
/** How many objects may enclose a copied value. */
export const DEPTH = 64;
const MAX_LENGTH = 0xffffffff, UNREAD = { __proto__: null }, FAILED = { __proto__: null };

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target
 * @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}
/** @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);

/** @typedef {{ __proto__: null, data: boolean, value: unknown, get: unknown, set: unknown, writable: boolean,
 *   enumerable: boolean, configurable: boolean }} Slot */
/** @param {boolean} data @returns {Slot} */
const blank = (data) => ({ __proto__: null, data, value: undefined, get: undefined, set: undefined,
  writable: false, enumerable: false, configurable: false });
/** No own descriptor at all: told apart from an own `{ value: undefined }`. */
export const MISSING = blank(false);
/** A descriptor whose trap threw, remembered. */
const BROKEN = blank(false);
/** @typedef {{ __proto__: null, list: unknown, proto: unknown, keys: unknown, named: Record<string, true> | null,
 *   symbols: symbol[], slots: Record<PropertyKey, Slot> }} Shape */
/** @typedef {ReturnType<typeof reader>} Reader */

/** @param {unknown} value @returns {value is object} */
export const isObject = (value) => value !== null && typeof value === 'object';

/** A canonical array index below `length`, else -1. @param {PropertyKey} key @param {number} length */
function indexIn(key, length) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < length && `${index}` === key ? index : -1;
}

/** The reader for one call. A read that fails throws an OpRefused with the code its caller names, never what a
 * trap threw; past STEPS it throws the call's own `stop`. */
export function reader() {
  /** @type {WeakMap<object, Shape>} */ const shapes = construct(SavedWeakMap, []);
  // This call's budget and its stop: charged outside every trap's try, so no catch of ours around a trap meets it.
  const budget = { __proto__: null, steps: 0, stop: new OpRefused('budget', 'the binding op is over STEPS reads') };
  /** @param {string} code @param {string} message @returns {never} */
  const refuse = (code, message) => {
    throw new OpRefused(code, message);
  };

  /** @param {number} count */
  function charge(count) {
    budget.steps += count;
    if (budget.steps > STEPS) throw budget.stop;
  }
  /** @param {object} value @returns {Shape} */
  function shapeOf(value) {
    let shape = apply(weakGet, shapes, [value]);
    if (shape === undefined) {
      shape = { __proto__: null, list: UNREAD, proto: UNREAD, keys: UNREAD, named: null, symbols: [],
        slots: create(null) };
      apply(weakSet, shapes, [value, shape]);
    }
    return shape;
  }
  /** One read of `name`; a trap that throws is remembered as FAILED, so it is never asked again this call.
   * @param {string} code @param {object} value @param {'list' | 'proto' | 'keys'} name @param {Function} read */
  function once(code, value, name, read) {
    const shape = shapeOf(value);
    if (shape[name] === UNREAD) {
      shape[name] = FAILED;
      try {
        shape[name] = apply(read, undefined, [value]);
      } catch {
        shape[name] = FAILED;
      }
    }
    if (shape[name] === FAILED) refuse(code, 'the binding input cannot be read as data');
    return shape[name];
  }
  /** @param {string} code @param {object} value */
  const listed = (code, value) => once(code, value, 'list', isArray) === true;
  /** @param {string} code @param {object} value @returns {PropertyKey[]} */
  function keysOf(code, value) {
    const keys = /** @type {PropertyKey[]} */ (once(code, value, 'keys', ownKeys)), shape = shapeOf(value);
    charge(keys.length);
    if (shape.named === null) {
      shape.named = create(null);
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (typeof key === 'symbol') append(shape.symbols, key);
        else put(shape.named, key, true);
      }
    }
    return keys;
  }
  /** Whether `key` is among the object's own keys, read and charged before one of its descriptors is.
   * @param {string} code @param {object} value @param {PropertyKey} key */
  function listedKey(code, value, key) {
    const shape = shapeOf(value);
    if (shape.named === null) keysOf(code, value);
    if (typeof key !== 'symbol') return apply(hasOwn, undefined, [shape.named, key]);
    for (let i = 0; i < shape.symbols.length; i++) if (shape.symbols[i] === key) return true;
    return false;
  }
  /** @param {string} code @param {object} value @param {PropertyKey} key @returns {Slot} */
  function slotOf(code, value, key) {
    if (!listedKey(code, value, key)) return MISSING;
    const slots = shapeOf(value).slots;
    if (!apply(hasOwn, undefined, [slots, key])) {
      /** @type {Slot} */ let read = BROKEN;
      try {
        const entry = apply(describe, undefined, [value, key]);
        if (entry === undefined) read = MISSING;
        else {
          // A full descriptor's own fields only: a data one has no own `get`, which Object.prototype may supply.
          read = blank(apply(hasOwn, undefined, [entry, 'value']));
          if (read.data) {
            read.value = entry.value;
            read.writable = entry.writable === true;
          } else {
            read.get = entry.get;
            read.set = entry.set;
          }
          read.enumerable = entry.enumerable === true; read.configurable = entry.configurable === true;
        }
      } catch {
        read = BROKEN;
      }
      put(slots, key, read);
    }
    if (slots[key] === BROKEN) refuse(code, 'the binding input cannot be read as data');
    return slots[key];
  }
  /** A list's length when `length` is an integer data property in range and every other own key is an exact
   * index below it, one each, else -1: read before an item is described.
   * @param {string} code @param {object} value @param {PropertyKey[]} keys */
  function lengthOf(code, value, keys) {
    let named = false;
    for (let i = 0; i < keys.length; i++) if (keys[i] === 'length') named = true;
    const read = named ? slotOf(code, value, 'length') : MISSING;
    const length = read.data && typeof read.value === 'number' ? read.value : -1;
    if (!apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH || keys.length !== length + 1) {
      return -1;
    }
    for (let i = 0; i < keys.length; i++) if (keys[i] !== 'length' && indexIn(keys[i], length) < 0) return -1;
    return length;
  }

  /** @param {string} code @param {unknown} value @param {number} depth @param {WeakMap<object, boolean>} open
   * @returns {unknown} */
  function copy(code, value, depth, open) {
    charge(1);
    // Past DEPTH is refused on the value's own visit: an empty record or list may sit at DEPTH, as a string may.
    if (depth > DEPTH) refuse(code, `the value is nested more than ${DEPTH} deep`);
    if (typeof value === 'function' || typeof value === 'symbol') refuse(code, 'the value must be data');
    if (!isObject(value)) return value;
    const list = listed(code, value), from = once(code, value, 'proto', protoOf);
    if (!(list ? from === ARRAY : from === OBJECT || from === null) || apply(weakGet, open, [value]) === true) {
      refuse(code, 'the value must be acyclic plain data');
    }
    const keys = keysOf(code, value);
    for (let i = 0; i < keys.length; i++) if (typeof keys[i] !== 'string') refuse(code, 'the value has string keys');
    const length = list ? lengthOf(code, value, keys) : keys.length;
    if (length < 0) refuse(code, 'the value must be a dense list');
    apply(weakSet, open, [value, true]);
    /** @type {Record<string, unknown> | unknown[]} */ const to = list ? [] : create(null);
    for (let i = 0; i < length; i++) {
      const key = list ? `${i}` : /** @type {string} */ (keys[i]), read = slotOf(code, value, key);
      if (!read.data || !read.enumerable) refuse(code, 'the value holds only enumerable data properties');
      put(to, key, copy(code, read.value, depth + 1, open));
    }
    apply(weakSet, open, [value, false]);
    return to;
  }

  return {
    stop: budget.stop,
    /** The own descriptor at `key`, MISSING for none; no getter runs and no prototype lends one.
     * @param {string} code @param {object} value @param {PropertyKey} key */
    slot(code, value, key) {
      charge(1);
      return slotOf(code, value, key);
    },
    /** The own data value at `key` of an object, undefined when it has none; an accessor is refused.
     * @param {string} code @param {unknown} value @param {PropertyKey} key */
    own(code, value, key) {
      charge(1);
      if (!isObject(value)) return undefined;
      const read = slotOf(code, value, key);
      if (read !== MISSING && !read.data) refuse(code, 'the binding input must hold its fields as data');
      return read.value;
    },
    /** An object's own keys, read once. @param {string} code @param {object} value */
    keys(code, value) {
      charge(1);
      return keysOf(code, value);
    },
    /** An object's prototype, read once. @param {string} code @param {object} value */
    proto(code, value) {
      charge(1);
      return once(code, value, 'proto', protoOf);
    },
    /** Whether `value` is an object that is no list. @param {string} code @param {unknown} value */
    record(code, value) {
      charge(1);
      return isObject(value) && !listed(code, value);
    },
    /** A list's own data items, its keys and length checked before an item is described.
     * @param {string} code @param {unknown} value @returns {unknown[]} */
    items(code, value) {
      charge(1);
      if (!isObject(value) || !listed(code, value)) refuse(code, 'the binding input needs a list');
      const length = lengthOf(code, value, keysOf(code, value));
      if (length < 0) refuse(code, 'the binding input needs a dense list');
      /** @type {unknown[]} */ const out = [];
      for (let i = 0; i < length; i++) {
        charge(1);
        const read = slotOf(code, value, `${i}`);
        if (!read.data || !read.enumerable) refuse(code, 'a list holds its items as data');
        put(out, i, read.value);
      }
      return out;
    },
    /** A copy of `value` as data, records on a null prototype. @param {string} code @param {unknown} value */
    copy: (code, value) => copy(code, value, 0, construct(SavedWeakMap, [])),
  };
}

