// What mail-matrix.js reads from a caller's checkpoint, as own data, beside page code that may replace a Reflect,
// Object, Array, Number or WeakMap member: each is taken here, at load, and called through the saved Reflect.apply.
// One reader serves one call. It reads an object's prototype, whether it is a list, its own keys and each named key's
// descriptor once, into one WeakMap memo, so an object met twice (a feature list two blocks share) is read once. No
// getter, setter or prototype member runs: an accessor reads as ACCESSOR, and an object a trap makes unreadable reads
// as UNREADABLE or as no record or list. A callable is never a record or a list, so none of its traps fires.
// Every visit, memo hits and primitives included, and every own key of a list is charged to this call's budget
// before anything is described; a memo hit on a list charges its whole read again, as the matrix walks it again.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap, SavedSymbol = Symbol;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, create = SavedObject.create, hasOwn = SavedObject.hasOwn;
const isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger, OBJECT = SavedObject.prototype;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How many values and own keys one call may read from its caller. */
export const STEPS = 250000;
/** How deep a value may sit: the checkpoint, its block list, a block, its feature list, a feature name. */
export const DEPTH = 4;
/** The largest length a list may have. */
const MAX_LENGTH = 0xffffffff;
/** What an accessor reads as: never called, so never a string, a record or a list. */
export const ACCESSOR = SavedSymbol('accessor');
/** What a key reads as when a trap throws on its descriptor. */
export const UNREADABLE = SavedSymbol('unreadable');
/** What a key with no own descriptor reads as, apart from an own data property whose value is undefined. */
const MISSING = SavedSymbol('missing');

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** @template T @param {T[]} list @param {T} value */
export const push = (list, value) => put(list, list.length, value);

/** Appends each item of a list of our own, by index. @template T @param {T[]} to @param {T[]} from */
export function appendAll(to, from) {
  for (let i = 0; i < from.length; i++) push(to, from[i]);
}

/** Whether a list of our own has a record whose `key` is `value`. @template {object} T @param {T[]} list
 * @param {keyof T} key @param {unknown} value */
export function holds(list, key, value) {
  for (let i = 0; i < list.length; i++) if (list[i][key] === value) return true;
  return false;
}

/** @typedef {{ length: number, items: Record<number, unknown>, gap: number, weight: number, below: number }} List */
/** @typedef {{ record?: boolean, list?: List | null, fields: Record<string, unknown> }} Entry */

/** A canonical array index, else -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && `${index}` === key ? index : -1;
}

/** The value of a descriptor read by the saved describe: MISSING for none, ACCESSOR for an accessor, UNREADABLE
 * when it throws. @param {object} value @param {string} key */
function own(value, key) {
  try {
    const slot = apply(describe, undefined, [value, key]);
    return slot === undefined ? MISSING : apply(hasOwn, undefined, [slot, 'value']) ? slot.value : ACCESSOR;
  } catch {
    return UNREADABLE;
  }
}

/** A per-call reader: `visit` charges a value, `record`, `field` and `list` read it once as own data. */
export function reader() {
  /** @type {WeakMap<object, Entry>} */ const memo = construct(SavedWeakMap, []);
  // This call's budget and its stop: only this call's stop ends a read, and no trap's catch can meet it.
  const budget = { __proto__: null, steps: 0, stop: { __proto__: null, message: '' } };

  /** @param {string} message @returns {never} */
  function halt(message) {
    budget.stop.message = message;
    throw budget.stop;
  }
  /** Charges `count` reads at `depth`, for a value read `below` levels under it, and halts past STEPS or DEPTH.
   * @param {number} count @param {number} depth @param {number} [below] */
  function charge(count, depth, below = 0) {
    budget.steps += count;
    if (budget.steps > STEPS) halt(`The checkpoint is over ${STEPS} reads.`);
    if (depth + below > DEPTH) halt(`The checkpoint nests over ${DEPTH} deep.`);
  }
  /** @param {object} value @returns {Entry} */
  function entry(value) {
    let found = apply(weakGet, memo, [value]);
    if (found === undefined) {
      found = /** @type {Entry} */ ({ __proto__: null, record: undefined, list: undefined, fields: create(null) });
      apply(weakSet, memo, [value, found]);
    }
    return found;
  }
  /** @param {object} value @param {PropertyKey[]} keys @param {number} depth @returns {List | null} */
  function listOf(value, keys, depth) {
    let named = false;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] === 'length') named = true;
      else if (indexOf(keys[i]) < 0) return null;
    }
    const length = named ? own(value, 'length') : undefined;
    if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH) {
      return null;
    }
    /** @type {Record<number, true>} */ const listed = create(null);
    for (let i = 0; i < keys.length; i++) {
      const index = indexOf(keys[i]);
      if (keys[i] === 'length') continue;
      if (index >= length) return null;
      put(listed, index, true);
    }
    /** @type {Record<number, unknown>} */ const items = create(null);
    const read = /** @type {List} */ ({ __proto__: null, length, items, gap: -1, weight: keys.length, below: 0 });
    // A list that lacks an index is read no further: its first gap is found from its own keys alone.
    if (keys.length !== length + 1) {
      let gap = 0;
      while (gap < length && listed[gap] === true) gap++;
      read.gap = gap;
      return read;
    }
    for (let index = 0; index < length; index++) {
      charge(1, depth + 1);
      const item = own(value, `${index}`);
      if (item === MISSING || item === UNREADABLE) return null;
      put(items, index, item);
    }
    read.weight += length;
    // A dense list with items reads one level below itself; an empty list, like a gap, reads none.
    read.below = length > 0 ? 1 : 0;
    return read;
  }
  return {
    /** Charges one visit of a value at `depth`. @param {number} depth */
    visit: (depth) => charge(1, depth),
    /** Ends this call with `message`, as its own stop. */
    halt,
    /** Whether `value` is a record of plain data: its prototype Object.prototype or none. @param {unknown} value */
    record(value) {
      if (value === null || typeof value !== 'object') return false;
      const found = entry(value);
      if (found.record === undefined) {
        let plain = false;
        try {
          const proto = apply(protoOf, undefined, [value]);
          plain = proto === OBJECT || proto === null;
        } catch {
          plain = false;
        }
        found.record = plain;
      }
      return found.record;
    },
    /** The own value at `key`, read once and charged as a visit at `depth`. @param {object} value @param {string} key
     * @param {number} depth */
    field(value, key, depth) {
      charge(1, depth);
      const fields = entry(value).fields;
      if (!apply(hasOwn, undefined, [fields, key])) {
        const read = own(value, key);
        put(fields, key, read === MISSING ? undefined : read);
      }
      return fields[key];
    },
    /** A list's own items by index, its first gap, or null for no dense list; already visited at `depth`.
     * @param {unknown} value @param {number} depth @returns {List | null} */
    list(value, depth) {
      if (value === null || typeof value !== 'object') return null;
      const found = entry(value);
      if (found.list !== undefined) {
        if (found.list !== null) charge(found.list.weight, depth, found.list.below);
        return found.list;
      }
      found.list = null;
      /** @type {PropertyKey[]} */ let keys;
      try {
        if (!apply(isArray, undefined, [value])) return null;
        keys = apply(ownKeys, undefined, [value]);
      } catch {
        return null;
      }
      charge(keys.length, depth);
      found.list = listOf(value, keys, depth);
      return found.list;
    },
    /** Whether `error` is this call's own stop. @param {unknown} error */
    stopped: (error) => error === budget.stop,
    /** The message this call's stop carries. */
    why: () => budget.stop.message,
  };
}
