// What snapshot.js reads from its caller: a grid record and its two track lists, through one reader per call. Each
// object's list check, own keys and each descriptor it needs are read once per call and kept in a WeakMap memo that
// is asked before any live check, a failure too, so a proxy revoked after its first read reads the same again. A
// callable is refused before any trap can fire, and a track list that is no array is never asked for its keys. Every
// visit (a primitive's too), own key (string or symbol, hidden or not), list length, item and output value is charged
// to the call's own budget, a memo hit again, so a huge or lying list stops through a stop token no other call sees.
// Every built-in is taken at load.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedWeakMap = WeakMap;
const apply = SavedReflect.apply, construct = SavedReflect.construct, ownKeys = SavedReflect.ownKeys;
const describe = SavedReflect.getOwnPropertyDescriptor, define = SavedReflect.defineProperty;
const hasOwn = SavedObject.hasOwn, create = SavedObject.create, isArray = SavedArray.isArray;
const memoGet = SavedWeakMap.prototype.get, memoSet = SavedWeakMap.prototype.set;

/** How many visits, keys, items and output values one call may spend: room for the million-track list a test
 * measures, with every key, item, edge and comparison counted. */
export const MAX_STEPS = 8000000;
/** How deep a read may go below the grid: a grid is two levels deep, so this only guards a future change. */
export const MAX_DEPTH = 8;

/** @typedef {{ __proto__?: null, data: boolean, value: unknown, enumerable: boolean }} Entry */
/** @typedef {{ __proto__?: null, fail: boolean, list: boolean, keyed: boolean, count: number,
 *   entries: Record<string, Entry | null>, tracks: number[] | null }} Own */
/** @typedef {{ __proto__?: null, memo: WeakMap<object, Own>, steps: number, token: object }} Reads */

/** Defines `value` at `key` as plain data; no setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  const entry = create(null);
  entry.value = value;
  entry.writable = true;
  entry.enumerable = true;
  entry.configurable = true;
  apply(define, undefined, [target, key, entry]);
}

/** A fresh reader with a stop token of its own for one public call. @returns {Reads} */
export function reader() {
  const reads = create(null);
  reads.memo = construct(SavedWeakMap, []);
  reads.steps = 0;
  reads.token = create(null);
  return reads;
}

/** Runs `body`; this call's own stop gives `stopped()`, and anything else passes through untouched.
 * @template T @param {Reads} reads @param {() => T} body @param {() => T} stopped @returns {T} */
export function within(reads, body, stopped) {
  try {
    return body();
  } catch (error) {
    if (error !== reads.token) throw error;
    return stopped();
  }
}

/** Counts `n` steps at `depth`, before the read they pay for; past MAX_STEPS or MAX_DEPTH the call stops.
 * @param {Reads} reads @param {number} n @param {number} depth */
export function charge(reads, n, depth) {
  reads.steps += n;
  if (reads.steps > MAX_STEPS || depth > MAX_DEPTH) throw reads.token;
}

/** The object's one read this call: list or not, then its own keys, counted. A list's `length` is one more step, one
 * level down, before its keys are asked, on a memo hit too. With `listOnly`, an object that is no array is never asked
 * for its keys, so its trap cannot run. @param {Reads} reads @param {object} value @param {number} depth
 * @param {boolean} listOnly @returns {Own} */
function ownOf(reads, value, depth, listOnly) {
  let own = /** @type {Own | undefined} */ (apply(memoGet, reads.memo, [value]));
  if (own === undefined) {
    own = /** @type {Own} */ (create(null));
    own.fail = false;
    own.list = false;
    own.keyed = false;
    own.count = 0;
    own.entries = create(null);
    own.tracks = null;
    // Kept before any trap runs, so a trap that throws leaves a failure, never a half-read object.
    apply(memoSet, reads.memo, [value, own]);
    try {
      own.list = apply(isArray, undefined, [value]);
    } catch {
      own.fail = true;
    }
  }
  if (own.list) charge(reads, 1, depth + 1);
  if (own.keyed) {
    charge(reads, own.count, depth);
    return own;
  }
  if (own.fail || (listOnly && !own.list)) return own;
  own.keyed = true;
  try {
    const keys = apply(ownKeys, undefined, [value]);
    own.count = keys.length;
  } catch {
    own.fail = true;
  }
  charge(reads, own.count, depth);
  return own;
}

/** The own descriptor at `key`, read once per call and kept as a record with no prototype; null when there is none.
 * A trap that throws fails the whole object. @param {Reads} reads @param {object} value @param {Own} own
 * @param {string} key @returns {Entry | null} */
function entryOf(reads, value, own, key) {
  if (own.fail) return null;
  if (apply(hasOwn, undefined, [own.entries, key])) return own.entries[key];
  /** @type {PropertyDescriptor | undefined} */ let found;
  try {
    found = apply(describe, undefined, [value, key]);
  } catch {
    own.fail = true;
    return null;
  }
  /** @type {Entry | null} */ let entry = null;
  if (found !== undefined) {
    entry = /** @type {Entry} */ (create(null));
    entry.data = apply(hasOwn, undefined, [found, 'value']);
    entry.value = entry.data ? found.value : undefined;
    entry.enumerable = apply(hasOwn, undefined, [found, 'enumerable']) && found.enumerable === true;
  }
  put(own.entries, key, entry);
  return entry;
}

/** @param {unknown} value @returns {value is object} */
const isObject = (value) => value !== null && typeof value === 'object';

/** The grid's own enumerable data fields, each read once; a callable, a primitive or an unreadable grid has none.
 * @param {Reads} reads @param {unknown} grid @param {readonly string[]} keys
 * @returns {Record<string, unknown>} */
export function fieldsOf(reads, grid, keys) {
  /** @type {Record<string, unknown>} */ const out = create(null);
  // The visit is charged before anything is asked or returned, a primitive's too.
  charge(reads, 1, 0);
  if (!isObject(grid)) return out;
  const own = ownOf(reads, grid, 0, false);
  for (let i = 0; i < keys.length; i += 1) {
    charge(reads, 1, 1);
    const entry = entryOf(reads, grid, own, keys[i]);
    if (entry !== null && entry.data && entry.enumerable) put(out, keys[i], entry.value);
  }
  // A trap that threw on a later field makes the whole grid unreadable: no field is the grid's.
  return own.fail ? create(null) : out;
}

/** A track list's own length when it is an array whose own data `length` is 0 to 2^32 - 1 and no longer than its own
 * keys allow (a longer one has a hole); else -1. @param {Reads} reads @param {object} list @param {Own} own */
function lengthOf(reads, list, own) {
  if (own.fail || !own.list) return -1;
  const entry = entryOf(reads, list, own, 'length');
  if (entry === null || !entry.data) return -1;
  const length = entry.value;
  return typeof length === 'number' && length >>> 0 === length && length < own.count ? length : -1;
}

/** The list's tracks, read once per call in index order whatever order its keys come in: own enumerable finite
 * numbers of at least 0, -0 as 0, with no hole; else none. Each item is charged before it is read.
 * @param {Reads} reads @param {unknown} list @returns {number[]} */
export function tracksOf(reads, list) {
  charge(reads, 1, 1);
  if (!isObject(list)) return [];
  const own = ownOf(reads, list, 1, true);
  if (own.tracks === null) {
    /** @type {number[]} */ let tracks = [];
    const length = lengthOf(reads, list, own);
    for (let i = 0; i < length; i += 1) {
      charge(reads, 1, 2);
      const entry = entryOf(reads, list, own, '' + i), track = entry === null ? undefined : entry.value;
      if (entry === null || !entry.data || !entry.enumerable || typeof track !== 'number' || !(track >= 0)
        || track === Infinity) {
        tracks = [];
        break;
      }
      put(tracks, i, track > 0 ? track : 0);
    }
    own.tracks = length < 0 || own.fail ? [] : tracks;
  }
  // A fresh copy each time, charged, so a list given as both cols and rows is two lists with the same tracks.
  const kept = own.tracks, out = /** @type {number[]} */ ([]);
  for (let i = 0; i < kept.length; i += 1) {
    charge(reads, 1, 2);
    put(out, i, kept[i]);
  }
  return out;
}
