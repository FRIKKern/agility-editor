// One mail-transform call's reader state and what it spends. The budget counts every read step, sort comparison and
// clone, and what reading the call's output back would cost. The descriptor cache makes each own key of each object
// described at most once per call, a trap's failure included, so a key read for the context is not read again for
// the candidate, and a list's `length` is described once.
const SavedReflect = Reflect, SavedWeakMap = WeakMap, SavedMap = Map;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, keysOf = Object.keys, freeze = Object.freeze;
const sort = Array.prototype.sort, isArray = Array.isArray, clone = structuredClone;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const mapGet = SavedMap.prototype.get, mapHas = SavedMap.prototype.has, mapSet = SavedMap.prototype.set;

/** How many steps one call may spend before it is refused. */
export const STEPS = 1000000;
/** A missing descriptor, so an own `{ value: undefined }` stays one. */
export const MISSING = freeze({ __proto__: null });
/** What the cache keeps for a key whose trap threw. */
const BROKEN = freeze({ __proto__: null });

/** @typedef {{ __proto__: null, state: number, list: boolean, names: string[], values: unknown[],
 *   error: unknown }} Entry */
/** @typedef {{ __proto__: null, steps: number, limit: number, stop: object, unreadable: object,
 *   memo: WeakMap<object, Entry>,
 *   described: WeakMap<object, Map<PropertyKey, object>>, weights: WeakMap<object, number> }} Reader */

/** Defines `value` at `key` as plain data: no setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);

/** A reader for one public call: its budget, private tokens, memo and caches. @returns {Reader} */
export function newReader() {
  return { __proto__: null, steps: 0, limit: STEPS, stop: { __proto__: null }, unreadable: { __proto__: null },
    memo: construct(SavedWeakMap, []), described: construct(SavedWeakMap, []), weights: construct(SavedWeakMap, []) };
}

/** Spends `count` steps, or throws the reader's stop. @param {Reader} reader @param {number} count */
export function spend(reader, count) {
  reader.steps += count;
  if (reader.steps > reader.limit) throw reader.stop;
}

/** Sorts `keys` in place in code-unit order, as the default sort, each comparison spent.
 * @param {Reader} reader @param {string[]} keys */
export function sortKeys(reader, keys) {
  apply(sort, keys, [(/** @type {string} */ a, /** @type {string} */ b) => {
    spend(reader, 1);
    return a < b ? -1 : a > b ? 1 : 0;
  }]);
}

/** `value`'s own descriptor of `key`, or MISSING, described at most once per call. A trap that throws, now or the
 * first time, throws the reader's unreadable token; what it threw is never touched.
 * @param {Reader} reader @param {object} value @param {PropertyKey} key @returns {object} */
export function describeOnce(reader, value, key) {
  let keys = apply(weakGet, reader.described, [value]);
  if (keys === undefined) {
    keys = construct(SavedMap, []);
    apply(weakSet, reader.described, [value, keys]);
  }
  if (apply(mapHas, keys, [key])) {
    const known = apply(mapGet, keys, [key]);
    if (known === BROKEN) throw reader.unreadable;
    return known;
  }
  /** @type {PropertyDescriptor | undefined} */ let entry;
  try {
    entry = apply(describe, undefined, [value, key]);
  } catch {
    apply(mapSet, keys, [key, BROKEN]);
    throw reader.unreadable;
  }
  const found = entry === undefined ? MISSING : entry;
  apply(mapSet, keys, [key, found]);
  return found;
}

/** At least what the reader spends sorting `count` keys: n·(⌈log2 n⌉ + 1) comparisons bound the default sort.
 * @param {number} count */
function comparisons(count) {
  let log = 0;
  for (let power = 1; power < count; power *= 2) log++;
  return count < 2 ? 0 : count * (log + 1);
}

/** At least what reading `value` back would spend, as a candidate is read: a step per value, per listed key and per
 * key compared, and a list's length. Each object is weighed once per call, so the walk costs no more than the weight
 * the caller then spends. It is the call's own data: plain records and lists of own data properties.
 * @param {Reader} reader @param {unknown} value @returns {number} */
function weigh(reader, value) {
  if (value === null || typeof value !== 'object') return 1;
  const known = apply(weakGet, reader.weights, [value]);
  if (known !== undefined) return known;
  const keys = apply(keysOf, undefined, [value]), record = /** @type {Record<string, unknown>} */ (value);
  let total = apply(isArray, undefined, [value]) ? 3 + keys.length : 1 + keys.length + comparisons(keys.length);
  for (let i = 0; i < keys.length; i++) total += weigh(reader, record[keys[i]]);
  apply(weakSet, reader.weights, [value, total]);
  return total;
}

/** Spends at least what reading `value` back would, so output the call makes is bounded by its budget too.
 * @param {Reader} reader @param {unknown} value */
export const spendOutput = (reader, value) => spend(reader, weigh(reader, value));

/** A structured clone of the call's own data, which spends what reading the copy back would.
 * @template T @param {Reader} reader @param {T} value @returns {T} */
export function cloneSpent(reader, value) {
  spendOutput(reader, value);
  return clone(value);
}
