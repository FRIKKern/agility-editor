// What conflict-merge.js reads from its caller: three revisions and a list of field paths, each copied as JSON data,
// once per call, with every built-in taken here at load and called through the saved Reflect.apply. One reader per
// call keeps one WeakMap: an object's list-ness, prototype, own keys and own data values are read once, and a revisit
// is copied again from what was read, never from the object. An object that could not be read is remembered as failed,
// so it is never read again. Every visit, own key and list length is charged to the call's own budget, a memo hit
// included; past it, or past MAX_DEPTH levels, the call's own stop ends the copy and the reader answers `ok: false`.

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, OBJECT = GLOBAL.Object;
const apply = REFLECT.apply, construct = REFLECT.construct, ownKeys = REFLECT.ownKeys;
const describe = REFLECT.getOwnPropertyDescriptor, define = REFLECT.defineProperty, protoOf = REFLECT.getPrototypeOf;
const freeze = OBJECT.freeze, hasOwn = OBJECT.hasOwn, OBJECT_PROTO = OBJECT.prototype;
const isArray = GLOBAL.Array.isArray, ARRAY_PROTO = GLOBAL.Array.prototype;
const isSafeInteger = GLOBAL.Number.isSafeInteger, isFinite = GLOBAL.Number.isFinite;
const SavedTypeError = GLOBAL.TypeError, SavedWeakMap = GLOBAL.WeakMap;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How many levels may enclose a value read. */
export const MAX_DEPTH = 256;
/** How many visits, own keys and list lengths one call may read, memo hits included. */
export const MAX_STEPS = 1 << 20;

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}
/** @param {object} record @param {PropertyKey} key */
export const has = (record, key) => apply(hasOwn, undefined, [record, key]);

/** The strings sorted by code unit, as Array.prototype.sort sorts them: a stable merge, skipped when they already are
 * in order. `charge` pays one step per item per pass; every index is checked against the length before it is read.
 * @param {string[]} list @param {(steps: number) => void} [charge] @returns {string[]} */
export function sortStrings(list, charge) {
  const n = list.length;
  /** @type {string[]} */ let from = [];
  let ordered = true;
  for (let i = 0; i < n; i++) {
    put(from, i, list[i]);
    if (i > 0 && from[i - 1] > from[i]) ordered = false;
  }
  if (charge !== undefined) charge(n);
  for (let w = 1; !ordered && w < n; w *= 2) {
    if (charge !== undefined) charge(n);
    /** @type {string[]} */ const to = [];
    for (let s = 0; s < n; s += 2 * w) {
      const mid = s + w < n ? s + w : n, end = s + 2 * w < n ? s + 2 * w : n;
      for (let i = s, j = mid, k = s; k < end && k < n; k++) {
        const left = i < mid && i < from.length, right = j < end && j < from.length;
        put(to, k, left && (!right || from[i] <= from[j]) ? from[i++] : from[j++]);
      }
    }
    from = to;
  }
  return from;
}

/** What a call knows of one object: whether it is a list, its own key count, the names it holds in copy order (each
 * index for a list) and the values read so far; `active` while its own copy is being made, so a revisit is a cycle.
 * @typedef {{ failed: boolean, list: boolean, count: number, names: string[], values: unknown[], done: boolean,
 *   active: boolean }} Entry */
/** @param {boolean} list @returns {Entry} */
const failed = (list) => freeze(/** @type {Entry} */ (/** @type {unknown} */ ({ __proto__: null, failed: true, list,
  count: 0, names: freeze([]), values: freeze([]), done: true, active: false })));
const FAILED = failed(false), FAILED_LIST = failed(true);

/** @typedef {{ ok: boolean, value: unknown }} Copied */
/** @param {boolean} ok @param {unknown} value @returns {Copied} */
const made = (ok, value) => /** @type {Copied} */ ({ __proto__: null, ok, value });
const unreadable = () => construct(SavedTypeError, ['cannot be read as JSON data']);

/**
 * A reader for one call: one memo, one budget and one private stop for everything it copies. `copy` keeps the JSON
 * data contract: null, strings, booleans and finite numbers (-0 as 0), and lists and records with no other prototype
 * whose own keys are strings naming enumerable data properties, a list dense from 0 to its own data length. It calls
 * `invalid` for anything else, or throws a fresh TypeError for a value a proxy trap makes unreadable, never what the
 * trap threw. A record's copy holds its keys sorted. It answers `ok: false` past the budget or the depth.
 * @param {(path: string, message: string) => never} invalid
 */
export function jsonReader(invalid) {
  const memo = construct(SavedWeakMap, []);
  const budget = { __proto__: null, steps: 0 }, stop = freeze({ __proto__: null });
  /** @param {number} steps */
  const charge = (steps) => {
    budget.steps += steps;
    if (budget.steps > MAX_STEPS) throw stop;
  };
  /** @param {number} depth */
  const step = (depth) => {
    charge(1);
    if (depth > MAX_DEPTH) throw stop;
  };
  /** Whether the next step at `depth` still fits, checked before a child's slot is described; nothing is charged.
   * @param {number} depth */
  const ahead = (depth) => {
    if (budget.steps + 1 > MAX_STEPS || depth > MAX_DEPTH) throw stop;
  };
  /** @param {object} value @param {boolean} list @param {unknown} error @returns {never} */
  const fail = (value, list, error) => {
    apply(weakSet, memo, [value, list ? FAILED_LIST : FAILED]);
    throw error;
  };

  /** One read of a new object: list-ness, a list's length step, prototype, then own keys and their count, each
   * charged before one is described. @param {object} value @param {string} path
   * @param {number} depth @returns {unknown} */
  const fresh = (value, path, depth) => {
    let list = true;
    try {
      list = apply(isArray, undefined, [value]);
    } catch {
      // Remembered as failed first, so a stop on its length step never leaves it to be read again.
      apply(weakSet, memo, [value, FAILED_LIST]);
      step(depth + 1);
      throw unreadable();
    }
    if (list) {
      try {
        step(depth + 1);
      } catch (error) {
        return fail(value, true, error);
      }
    }
    let proto = null;
    try {
      proto = apply(protoOf, undefined, [value]);
    } catch {
      return fail(value, list, unreadable());
    }
    if (proto !== (list ? ARRAY_PROTO : OBJECT_PROTO) && (list || proto !== null)) {
      return fail(value, list, invalidOf(path, 'expected acyclic JSON data'));
    }
    /** @type {PropertyKey[]} */ let keys;
    try {
      keys = apply(ownKeys, undefined, [value]);
    } catch {
      return fail(value, list, unreadable());
    }
    try {
      charge(keys.length);
    } catch (error) {
      return fail(value, list, error);
    }
    for (let i = 0; i < keys.length; i++) {
      if (typeof keys[i] !== 'string') return fail(value, list, invalidOf(path, 'expected string keys'));
    }
    const entry = /** @type {Entry} */ (/** @type {unknown} */ ({ __proto__: null, failed: false, list,
      count: keys.length, names: [], values: [], done: false, active: true }));
    apply(weakSet, memo, [value, entry]);
    try {
      return fill(value, entry, keys, path, depth);
    } catch (error) {
      return fail(value, list, error);
    }
  };
  /** Each own data value of a new object, in copy order, each child copied as soon as it is read. @param {object} value
   * @param {Entry} entry @param {PropertyKey[]} keys @param {string} path @param {number} depth @returns {unknown} */
  const fill = (value, entry, keys, path, depth) => {
    const list = entry.list;
    if (list) {
      let size;
      try {
        const field = apply(describe, undefined, [value, 'length']);
        size = field !== undefined && has(field, 'value') ? field.value : undefined;
      } catch {
        throw unreadable();
      }
      if (!apply(isSafeInteger, undefined, [size]) || keys.length !== /** @type {number} */ (size) + 1) {
        invalid(path, 'expected a dense list');
      }
      for (let i = 0; i < /** @type {number} */ (size) && i < keys.length; i++) put(entry.names, i, `${i}`);
    } else {
      entry.names = sortStrings(/** @type {string[]} */ (keys), charge);
    }
    const copy = list ? [] : {};
    for (let i = 0; i < entry.names.length; i++) {
      const key = entry.names[i];
      let field;
      ahead(depth + 1);
      try {
        field = apply(describe, undefined, [value, key]);
      } catch {
        throw unreadable();
      }
      if (field === undefined || field.enumerable !== true || !has(field, 'value')) {
        invalid(path, 'expected enumerable data properties');
      }
      put(entry.values, i, field.value);
      put(copy, key, visit(field.value, `${path}.${key}`, depth + 1));
    }
    entry.done = true;
    entry.active = false;
    return copy;
  };
  /** The refusal `invalid` throws, caught so the object can be marked failed first. @param {string} path
   * @param {string} message */
  const invalidOf = (path, message) => {
    try {
      return invalid(path, message);
    } catch (error) {
      return error;
    }
  };

  /** @param {unknown} value @param {string} path @param {number} depth @returns {unknown} */
  const visit = (value, path, depth) => {
    step(depth);
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number' && apply(isFinite, undefined, [value])) return value === 0 ? 0 : value;
    if (value === undefined || typeof value !== 'object') return invalid(path, 'expected acyclic JSON data');
    const known = /** @type {Entry | undefined} */ (apply(weakGet, memo, [value]));
    if (known === undefined) return fresh(value, path, depth);
    // A revisit pays what the first visit paid: the list's length step, then every own key, before anything else.
    if (known.list) step(depth + 1);
    charge(known.count);
    if (known.failed) throw unreadable();
    if (known.active || !known.done) return invalid(path, 'expected acyclic JSON data');
    known.active = true;
    const copy = known.list ? [] : {};
    try {
      for (let i = 0; i < known.names.length && i < known.values.length; i++) {
        const key = known.names[i];
        put(copy, key, visit(known.values[i], `${path}.${key}`, depth + 1));
      }
    } catch (error) {
      return fail(/** @type {object} */ (value), known.list, error);
    }
    known.active = false;
    return copy;
  };

  /** A detached copy of `value`, or `ok: false` past the call's budget or depth. @param {unknown} value
   * @param {string} path @returns {Copied} */
  const copy = (value, path) => {
    try {
      return made(true, visit(value, path, 0));
    } catch (error) {
      if (error === stop) return made(false, undefined);
      throw error;
    }
  };
  return freeze({ __proto__: null, copy });
}
