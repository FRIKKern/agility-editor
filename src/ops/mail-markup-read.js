// The mail ledger validateMailHtml (mail-markup.js) checks a message against, read from its caller by one reader per
// call with every built-in taken at load. A value is read only as own data: an object's own keys are listed once and
// each key it needs described once, into one WeakMap memo that also keeps a failure, so an alias or an entry met
// twice meets no trap twice. A callable is refused before any key or trap of it is read; a getter never runs; a key
// left out is never found on Object.prototype; and a trap that throws refuses the ledger, never escapes. Every own
// key is charged, string or symbol, enumerable or not; a list's length costs a step and sits a level deeper; and an
// object met again costs its whole read again. Past STEPS reads or DEPTH levels, the ledger is refused.

import { fieldPath } from '../model/binding.js';
import { add, holds, mapHolds, mapPut, matches, newMap, newSet, put, wellFormed } from './mail-markup-text.js';

// mail-markup.js checks each field marker by the same path test the ledger's references meet.
export { fieldPath };

const SavedReflect = Reflect, SavedArray = Array, SavedWeakMap = WeakMap, SavedObject = Object;
const apply = SavedReflect.apply, construct = SavedReflect.construct, describe = SavedReflect.getOwnPropertyDescriptor;
const ownKeys = SavedReflect.ownKeys, isArray = SavedArray.isArray, hasOwn = SavedObject.hasOwn;
const create = SavedObject.create;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set, weakHas = SavedWeakMap.prototype.has;

/** How many values, own keys and lengths one ledger may cost. */
export const STEPS = 100000;
/** How deep a value, or a list's length, may sit. */
export const DEPTH = 8;

// The keys a ledger or its entries have. Others are charged and never described.
const WANTED = ['entries', 'id', 'boundFieldRefs', 'sourceType'];
const FAILED = 'failed', FAILED_LIST = 'failed-list';
const VISIBLE = /[^\s\p{Default_Ignorable_Code_Point}]/u;

/** @typedef {{ __proto__: null, list: boolean, values: unknown[], weight: number }} Read */
/** @typedef {{ __proto__: null, refs: Set<string>, sourceType: string }} Entry */
/** @typedef {{ __proto__: null, order: string[], byId: Map<string, Entry> }} Ledger */

/** @param {unknown} value @returns {value is string} */
const visible = (value) => typeof value === 'string' && matches(VISIBLE, value);

/** The ledger `spec` holds: its entries in order, each block id with its field references and source type; or
 * undefined for anything that is not one, or cannot be read as own data within the budget. @param {unknown} spec
 * @returns {Ledger | undefined} */
export function readMailLedger(spec) {
  /** @type {WeakMap<object, Read | typeof FAILED | typeof FAILED_LIST>} */ const memo = construct(SavedWeakMap, []);
  // This call's stop, made here and never handed out: no trap's catch can meet it.
  const stop = create(null);
  let steps = 0;

  /** @returns {never} */
  const halt = () => { throw stop; };
  /** @param {number} count */
  function charge(count) {
    steps += count;
    if (steps > STEPS) halt();
  }
  /** @param {number} depth */
  const deep = (depth) => depth > DEPTH && halt();
  /** @param {object} value @param {boolean} list @returns {never} */
  function fail(value, list) {
    apply(weakSet, memo, [value, list ? FAILED_LIST : FAILED]);
    return halt();
  }
  /** One live read: a throw refuses the ledger. @template T @param {object} value @param {boolean} list
   * @param {() => T} get @returns {T} */
  function live(value, list, get) {
    try {
      return get();
    } catch {
      return fail(value, list);
    }
  }
  /** An own data value, or undefined when the key is not own; an accessor is refused, never run.
   * @param {object} value @param {boolean} list @param {PropertyKey} key */
  function own(value, list, key) {
    const entry = live(value, list, () => apply(describe, undefined, [value, key]));
    if (entry === undefined) return undefined;
    if (!apply(hasOwn, undefined, [entry, 'value'])) return fail(value, list);
    return entry.value;
  }
  /** An object read once per call, as a list or a record; met again, it costs its whole read again.
   * @param {unknown} value @param {boolean} list @param {number} depth @returns {unknown[]} */
  function read(value, list, depth) {
    charge(1);
    deep(depth);
    // A callable, like every other non-object, is refused before any key or trap of it is read.
    if (typeof value !== 'object' || value === null) return halt();
    const seen = apply(weakHas, memo, [value]) ? apply(weakGet, memo, [value]) : undefined;
    if (seen === FAILED || seen === FAILED_LIST) return halt();
    if (seen !== undefined) {
      if (seen.list !== list) return halt();
      charge(seen.weight - 1);
      if (list) deep(depth + 1);
      return seen.values;
    }
    const before = steps - 1;
    const isList = live(value, list, () => apply(isArray, undefined, [value]));
    if (isList !== list) return fail(value, list);
    const keys = live(value, list, () => apply(ownKeys, undefined, [value]));
    charge(keys.length);
    /** @type {unknown[]} */ const values = [];
    if (list) {
      charge(1);
      deep(depth + 1);
      const length = own(value, list, 'length');
      if (typeof length !== 'number' || length >>> 0 !== length || length >= keys.length) return fail(value, list);
      // Items by index, never by the order the keys were listed in; a hole refuses the list.
      for (let i = 0; i < length; i++) {
        const item = own(value, list, `${i}`);
        if (item === undefined) return fail(value, list);
        put(values, item);
      }
    } else {
      /** @type {Set<PropertyKey>} */ const present = newSet();
      for (let i = 0; i < keys.length; i++) add(present, keys[i]);
      for (let i = 0; i < WANTED.length; i++) put(values, holds(present, WANTED[i]) ? own(value, list, WANTED[i])
        : undefined);
    }
    apply(weakSet, memo, [value, /** @type {Read} */ ({ __proto__: null, list, values, weight: steps - before })]);
    return values;
  }

  try {
    const entries = read(read(spec, false, 0)[0], true, 1);
    if (!entries.length) return undefined;
    /** @type {string[]} */ const order = [];
    /** @type {Map<string, Entry>} */ const byId = newMap();
    for (let i = 0; i < entries.length; i++) {
      const entry = read(entries[i], false, 2), key = entry[1], sourceType = entry[3];
      if (!visible(key) || !visible(sourceType)) return undefined;
      const id = wellFormed(key);
      if (mapHolds(byId, id)) return undefined;
      const items = read(entry[2], true, 3);
      /** @type {Set<string>} */ const refs = newSet();
      for (let j = 0; j < items.length; j++) {
        charge(1);
        deep(4);
        const ref = items[j];
        if (typeof ref !== 'string' || !fieldPath(ref) || holds(refs, ref)) return undefined;
        add(refs, ref);
      }
      put(order, id);
      mapPut(byId, id, /** @type {Entry} */ ({ __proto__: null, refs, sourceType }));
    }
    return { __proto__: null, order, byId };
  } catch (error) {
    if (error !== stop) throw error;
    return undefined;
  }
}
