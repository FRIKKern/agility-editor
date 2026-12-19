// What validateSection reads from a caller's section, as own data, beside page code that may replace a Reflect,
// Object, Array, Number or WeakMap member: each is taken here, at load, and called through the saved Reflect.apply.
// One reader serves one call. Each object's list kind, own keys and own descriptors are read once, into one WeakMap
// memo shared by every argument, and an object a trap makes unreadable is remembered as unreadable. No getter, setter
// or prototype member runs, and a callable is never a record or a list, so none of its traps fires. Every visit,
// primitives and memo hits included, and every own key is charged to this call's own budget before any descriptor is
// read; a memo hit on a copied value charges its whole first read again, and checks the levels it reads below itself.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap, SavedSymbol = Symbol;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const create = SavedObject.create, hasOwn = SavedObject.hasOwn, keysOf = SavedObject.keys;
const isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How many values and own keys one call may read from its caller. */
export const STEPS = 250000;
/** How deep a value may sit below the section. */
export const DEPTH = 32;
/** What a callable reads as: never a record, a list or a string, and none of its traps fires. */
export const CALLABLE = SavedSymbol('callable');
/** What a key with no own descriptor reads as, apart from an own data property whose value is undefined. */
const MISSING = SavedSymbol('missing');
/** What a descriptor reads as when it is an accessor or not enumerable: never called, never copied. */
const SKIPPED = SavedSymbol('skipped');

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** A canonical array index, else -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && `${index}` === key ? index : -1;
}

/** @typedef {{ list: boolean, keys: PropertyKey[], fields: Record<string, unknown>, items: unknown[],
 * dense: boolean, copy?: unknown, weight: number, height: number, state: number }} Entry */

/** A per-call reader of one section. */
export function reader() {
  /** @type {WeakMap<object, Entry | null>} */ const memo = construct(SavedWeakMap, []);
  // This call's budget and its stops: only this call's stops end a read, and no trap's catch can meet them.
  const budget = { __proto__: null, steps: 0, cuts: 0, stop: { __proto__: null, message: '' },
    unreadable: { __proto__: null } };

  /** @param {string} message @returns {never} */
  function halt(message) {
    budget.stop.message = message;
    throw budget.stop;
  }
  /** Charges `count` reads at `depth` for a value read `below` levels under it. @param {number} count
   * @param {number} depth @param {number} [below] */
  function charge(count, depth, below = 0) {
    budget.steps += count;
    if (budget.steps > STEPS) halt(`a section is at most ${STEPS} reads`);
    if (depth + below > DEPTH) halt(`a section nests at most ${DEPTH} deep`);
  }
  /** The own data value at `key`: MISSING, SKIPPED (an accessor, or not enumerable unless `hidden` may be), or a
   * throw of this call's unreadable stop. @param {object} value @param {PropertyKey} key @param {boolean} [hidden] */
  function own(value, key, hidden = false) {
    /** @type {PropertyDescriptor | undefined} */ let slot;
    try {
      slot = apply(describe, undefined, [value, key]);
    } catch {
      throw budget.unreadable;
    }
    if (slot === undefined) return MISSING;
    return (hidden || slot.enumerable === true) && apply(hasOwn, undefined, [slot, 'value']) ? slot.value : SKIPPED;
  }
  /** Reads `value`'s own keys and data once, its keys charged before any descriptor. A list is dense only when every
   * key is `length` or an index under an integer length and no index is missing. @param {object} value
   * @param {number} depth @returns {Entry} */
  function shape(value, depth) {
    const known = apply(weakGet, memo, [value]);
    if (known === null) throw budget.unreadable;
    if (known !== undefined) return charge(known.keys.length, depth), known;
    apply(weakSet, memo, [value, null]);
    /** @type {boolean} */ let list;
    /** @type {PropertyKey[]} */ let keys;
    try {
      list = apply(isArray, undefined, [value]);
      keys = apply(ownKeys, undefined, [value]);
    } catch {
      throw budget.unreadable;
    }
    charge(keys.length, depth);
    const found = /** @type {Entry} */ ({ __proto__: null, list, keys, fields: create(null), items: [], dense: false,
      copy: undefined, weight: 0, height: 0, state: 0 });
    if (list) readList(value, keys, depth, found);
    else for (let i = 0; i < keys.length; i++) {
      if (typeof keys[i] !== 'string') continue;
      const data = own(value, keys[i]);
      if (data !== MISSING && data !== SKIPPED) put(found.fields, keys[i], data);
    }
    apply(weakSet, memo, [value, found]);
    return found;
  }
  /** @param {object} value @param {PropertyKey[]} keys @param {number} depth @param {Entry} found */
  function readList(value, keys, depth, found) {
    let named = false;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] === 'length') named = true;
      else if (indexOf(keys[i]) < 0) return;
    }
    const length = named ? own(value, 'length', true) : undefined;
    if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > 0xffffffff) {
      return;
    }
    for (let i = 0; i < keys.length; i++) if (keys[i] !== 'length' && indexOf(keys[i]) >= length) return;
    if (keys.length !== length + 1) return;
    /** @type {unknown[]} */ const items = [];
    for (let index = 0; index < length; index++) {
      const item = own(value, `${index}`);
      if (item === MISSING || item === SKIPPED) return;
      put(items, index, item);
    }
    found.items = items;
    found.dense = true;
  }
  /** Charges one visit of `value` at `depth`, before anything else is asked of it. @param {unknown} value
   * @param {number} depth @returns {value is object} */
  function visit(value, depth) {
    charge(1, depth);
    return value !== null && typeof value === 'object';
  }
  /** `value` copied as own data at `depth`: records with no prototype, lists of our own, CALLABLE for a callable, and
   * undefined for a list that is no dense list or a value met again inside itself (a cut). @param {unknown} value
   * @param {number} depth @returns {unknown} */
  function copy(value, depth) {
    if (!visit(value, depth)) return typeof value === 'function' ? CALLABLE : value;
    const found = shape(value, depth);
    if (found.state === 1) return budget.cuts++, undefined;
    if (found.state === 2) return charge(found.weight, depth, found.height), found.copy;
    const start = budget.steps, cuts = budget.cuts;
    found.state = 1;
    let height = 0;
    /** @type {Record<PropertyKey, unknown> | undefined} */ let out;
    if (found.list && !found.dense) out = undefined;
    else {
      const raw = found.list ? found.items : found.fields;
      out = found.list ? [] : create(null);
      const keys = found.list ? null : apply(keysOf, undefined, [raw]);
      const count = found.list ? found.items.length : keys.length;
      for (let i = 0; i < count; i++) {
        const key = found.list ? i : keys[i];
        const item = copy(raw[key], depth + 1);
        const below = item !== null && typeof item === 'object' ? apply(weakGet, memo, [raw[key]])?.height ?? 0 : 0;
        put(out, key, item);
        if (below + 1 > height) height = below + 1;
      }
    }
    found.copy = out;
    found.weight = budget.steps - start;
    found.height = height;
    // A copy with a cut in it is kept for this path alone: met again elsewhere, it is copied again, as its cut lands
    // elsewhere. Its reads stay in the memo, so it is still read once, and each copy is charged again.
    found.state = budget.cuts === cuts ? 2 : 0;
    return out;
  }
  return {
    visit,
    copy,
    /** The own data of a record or the items of a dense list, read once: their values are still the caller's.
     * @param {object} value @param {number} depth */
    shape: (value, depth) => shape(value, depth),
    /** Whether `error` is this call's budget stop. @param {unknown} error */
    stopped: (error) => error === budget.stop,
    /** The message this call's budget stop carries. */
    why: () => budget.stop.message,
  };
}
