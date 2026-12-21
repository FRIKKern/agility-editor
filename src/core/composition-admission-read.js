// The one read of what admitComposition is handed. It runs beside page code that may replace a Reflect, Object,
// Array, Number, Set, WeakMap or WeakSet member, or plant a getter or key on Object.prototype or Array.prototype, so
// every built-in it uses is taken here, at load, and called through the saved Reflect.apply. Within one call each
// object is read once, through one memo shared by the composition and the options: its prototype, whether it is a
// list, its own keys, then each key's descriptor, once. No getter runs, no prototype supplies a value and a proxy
// cannot answer twice. Every visit, a primitive and a repeat too, and every own key counts against one budget, so a
// wide, deep or shared input is refused, never walked without end. The copy keeps the author's key order.

const apply = Reflect.apply, construct = Reflect.construct, define = Reflect.defineProperty;
const ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor, protoOf = Reflect.getPrototypeOf;
const hasOwn = Object.hasOwn, isArray = Array.isArray, isFinite = Number.isFinite;
const isSafeInteger = Number.isSafeInteger, isInteger = Number.isInteger, OBJECT = Object.prototype;
const ARRAY = Array.prototype, SavedSet = Set, SavedWeakMap = WeakMap, SavedWeakSet = WeakSet;
const memoGet = WeakMap.prototype.get, memoSet = WeakMap.prototype.set;
const isActive = WeakSet.prototype.has, enter = WeakSet.prototype.add, leave = WeakSet.prototype.delete;
const setValues = Set.prototype.values;
const setNext = /** @type {Iterator<unknown>} */ (apply(setValues, construct(SavedSet, []), [])).next;
const MAX_LENGTH = 0xffffffff;
export const MAX_DEPTH = 64, MAX_STEPS = 0x40000;

/** @typedef {(path: string, message: string) => never} Refuse */
/** One object read once: its prototype, whether it is a list, its own keys, and (once asked) each descriptor, or
 * null where a trap threw. @typedef {{ proto: object | null, list: boolean, keys: PropertyKey[],
 *   slots: Record<string, PropertyDescriptor | undefined> | null, broken: boolean }} Raw */
/** One call: what it read, the values it is inside, its visits and how it refuses.
 * @typedef {{ memo: WeakMap<object, Raw | null>, active: WeakSet<object>, steps: number, refuse: Refuse }} Call */

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}

/** Whether a record built here has `key` as its own. @param {object} record @param {PropertyKey} key */
export const has = (record, key) => apply(hasOwn, undefined, [record, key]);

/** Counts `n` visits to the caller's values; past the budget the call is refused, never cut short.
 * @param {Call} call @param {number} n @param {string} path */
function charge(call, n, path) {
  call.steps += n;
  if (call.steps > MAX_STEPS) call.refuse(path, 'the composition is too large to read');
}

/** `value`'s prototype, list-ness and own keys, read once per call; a throwing trap is refused as data.
 * @param {Call} call @param {object} value @param {string} path @returns {Raw} */
function raw(call, value, path) {
  /** @type {Raw | null | undefined} */ let entry = apply(memoGet, call.memo, [value]);
  if (entry === undefined) {
    entry = null;
    try {
      const proto = apply(protoOf, undefined, [value]), list = apply(isArray, undefined, [value]);
      entry = { proto, list, keys: apply(ownKeys, undefined, [value]), slots: null, broken: false };
    } catch { /* unreadable: refused below */ }
    apply(memoSet, call.memo, [value, entry]);
  }
  if (entry === null) return call.refuse(path, 'cannot be read as JSON data');
  return entry;
}

/** The descriptor of `key`, read once per call. @param {Call} call @param {object} value @param {Raw} entry
 * @param {string} key @param {string} path */
function slot(call, value, entry, key, path) {
  if (entry.slots === null) entry.slots = { __proto__: null };
  if (!entry.broken && !has(entry.slots, key)) {
    try {
      put(entry.slots, key, apply(describe, undefined, [value, key]));
    } catch { entry.broken = true; }
  }
  if (entry.broken) return call.refuse(path, 'cannot be read as JSON data');
  return entry.slots[key];
}

/** The data a descriptor holds: an accessor, a hidden key or a key a proxy did not describe is refused.
 * @param {Call} call @param {PropertyDescriptor | undefined} found @param {string} path */
function dataOf(call, found, path) {
  if (found === undefined || !has(found, 'value') || found.enumerable !== true) {
    call.refuse(path, 'expected enumerable data properties');
  }
  return /** @type {PropertyDescriptor} */ (found).value;
}

/** An array index written the one way String writes it, or -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && `${index}` === key ? index : -1;
}

/** A list's own length, once every own key is `length` or an index below it, and each index is there.
 * @param {Call} call @param {object} value @param {Raw} entry @param {string} path */
function exactLength(call, value, entry, path) {
  const found = slot(call, value, entry, 'length', path);
  const length = found !== undefined && has(found, 'value') ? found.value : -1;
  if (typeof length !== 'number' || !apply(isSafeInteger, undefined, [length]) || length < 0 ||
    length > MAX_LENGTH || entry.keys.length !== length + 1) call.refuse(path, 'expected a dense list');
  let indexes = 0, named = false;
  for (let i = 0; i < entry.keys.length; i++) {
    const key = /** @type {string} */ (entry.keys[i]);
    if (key === 'length' && !named) named = true;
    else if (indexOf(key) < 0 || indexOf(key) >= length) call.refuse(path, 'expected a dense list');
    else indexes++;
  }
  if (!named || indexes !== length) call.refuse(path, 'expected a dense list');
  return length;
}

/** A plain JSON copy of `value`, read once per object per call.
 * @param {Call} call @param {unknown} value @param {string} path @param {number} depth @returns {unknown} */
function copy(call, value, path, depth) {
  charge(call, 1, path);
  if (depth > MAX_DEPTH) call.refuse(path, 'the composition is nested too deeply');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && apply(isFinite, undefined, [value])) return value === 0 ? 0 : value;
  if (typeof value !== 'object') return call.refuse(path, 'expected acyclic JSON data');
  if (apply(isActive, call.active, [value])) call.refuse(path, 'expected acyclic JSON data');
  const entry = raw(call, value, path), keys = entry.keys;
  charge(call, keys.length, path);
  if (entry.list ? entry.proto !== ARRAY : entry.proto !== OBJECT && entry.proto !== null) {
    call.refuse(path, 'expected acyclic JSON data');
  }
  for (let i = 0; i < keys.length; i++) if (typeof keys[i] !== 'string') call.refuse(path, 'expected string keys');
  apply(enter, call.active, [value]);
  /** @type {Record<string, unknown> | unknown[]} */ let out;
  if (entry.list) {
    const length = exactLength(call, value, entry, path);
    out = [];
    for (let i = 0; i < length; i++) {
      const at = `${path}.${i}`;
      put(out, i, copy(call, dataOf(call, slot(call, value, entry, `${i}`, at), at), at, depth + 1));
    }
  } else {
    out = {};
    for (let i = 0; i < keys.length; i++) {
      const key = /** @type {string} */ (keys[i]), at = `${path}.${key}`;
      put(out, key, copy(call, dataOf(call, slot(call, value, entry, key, at), at), at, depth + 1));
    }
  }
  apply(leave, call.active, [value]);
  return out;
}

/** The ids `taken` names, as keys of a record with no prototype: a dense list of strings, or a Set walked by the
 * Set iterator saved at load. @param {Call} call @param {unknown} taken */
function takenIds(call, taken) {
  /** @type {Record<string, true>} */ const ids = { __proto__: null };
  if (taken === undefined) return ids;
  /** @param {unknown} id */
  const add = (id) => {
    if (typeof id !== 'string') call.refuse('options.taken', 'taken lists ids');
    put(ids, /** @type {string} */ (id), true);
  };
  /** @type {Iterator<unknown> | null} */ let walk = null;
  try { walk = apply(setValues, taken, []); } catch { /* not a Set */ }
  if (walk !== null) {
    for (let next = apply(setNext, walk, []); !next.done; next = apply(setNext, walk, [])) {
      charge(call, 1, 'options.taken');
      add(next.value);
    }
    return ids;
  }
  const list = copy(call, taken, 'options.taken', 1);
  if (!apply(isArray, undefined, [list])) return call.refuse('options.taken', 'taken lists ids');
  const items = /** @type {unknown[]} */ (list);
  for (let i = 0; i < items.length; i++) add(items[i]);
  return ids;
}

/** The composition as a plain JSON copy and the ids already in use. Null options read as none; of the options only
 * an own `taken` is read, as data, so no prototype or getter supplies one.
 * @param {unknown} input @param {unknown} options @param {Refuse} refuse
 * @returns {{ data: unknown, taken: Record<string, true> }} */
export function readAdmission(input, options, refuse) {
  /** @type {Call} */ const call = { memo: construct(SavedWeakMap, []), active: construct(SavedWeakSet, []), steps: 0,
    refuse };
  const data = copy(call, input, 'composition', 0);
  let taken;
  if (options !== null && typeof options === 'object') {
    charge(call, 1, 'options');
    const entry = raw(call, options, 'options');
    charge(call, entry.keys.length, 'options');
    for (let i = 0; i < entry.keys.length; i++) {
      if (entry.keys[i] === 'taken') taken = dataOf(call, slot(call, options, entry, 'taken', 'options.taken'),
        'options.taken');
    }
  }
  return { data, taken: takenIds(call, taken) };
}
