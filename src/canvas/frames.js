// Which frame a section draws and where its blocks go (seam 1): grid.js re-exports these, so callers keep one import.
// The section, its layout, frames, a frame and places are read as own enumerable data only, as model/place.js reads
// them: a getter never runs, an inherited, hidden or symbol key names no frame, each (object, key) and each key list
// is read once per call, and a proxy trap that throws or a revoked proxy holds nothing and throws nothing. No member
// a page could replace on a prototype or a global is leaned on: each is taken once, at load.
import { compactSuggestion } from '../geometry/compact-policy.js';
import { COMPACT_COLS, frameAt } from '../model/place.js';

export { frameAt };

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {{ value: unknown, enumerable: boolean } | null} Entry */
/** @typedef {{ d: Map<object, Map<string, Entry>>, k: Map<object, string[]> }} Reads */

const SavedMap = Map;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Object.getOwnPropertyDescriptor;
const defineProperty = Object.defineProperty, hasOwn = Object.hasOwn, isArray = Array.isArray;
const exec = RegExp.prototype.exec, isFiniteNumber = Number.isFinite, isSafeInteger = Number.isSafeInteger;

const TOKEN_RE = /^token:([a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+)$/;

/** A fresh per-call cache. @returns {Reads} */
const fresh = () => /** @type {Reads} */ ({ __proto__: null, d: new SavedMap(), k: new SavedMap() });

/** An object that is no list; a revoked proxy is none. @param {unknown} value @returns {value is object} */
function isRecord(value) {
  try {
    return value !== null && typeof value === 'object' && !isArray(value);
  } catch {
    return false;
  }
}

/** Array.isArray, but a revoked proxy is no list. @param {unknown} value @returns {value is unknown[]} */
function isList(value) {
  try {
    return isArray(value);
  } catch {
    return false;
  }
}

/** A record's own data property (any object's when `any`), described once per call; else null. @param {Reads} reads
 * @param {unknown} value @param {unknown} key @param {boolean} [any] @returns {Entry} */
function slot(reads, value, key, any = false) {
  if (!(any ? value !== null && typeof value === 'object' : isRecord(value))) return null;
  if (typeof key !== 'string' && typeof key !== 'number') return null;
  const k = '' + key;
  let seen = apply(mapGet, reads.d, [value]);
  if (seen === undefined) apply(mapSet, reads.d, [value, seen = new SavedMap()]);
  if (apply(mapHas, seen, [k])) return apply(mapGet, seen, [k]);
  /** @type {Entry} */ let found = null;
  try {
    const entry = describe(value, k);
    if (entry !== undefined && hasOwn(entry, 'value')) {
      found = /** @type {Entry} */ ({ __proto__: null, value: entry.value, enumerable: entry.enumerable === true });
    }
  } catch {
    found = null;
  }
  apply(mapSet, seen, [k, found]);
  return found;
}

/** An own enumerable data value. @param {Reads} reads @param {unknown} value @param {unknown} key
 * @param {boolean} [any] */
function own(reads, value, key, any = false) {
  const entry = slot(reads, value, key, any);
  return entry !== null && entry.enumerable ? entry.value : undefined;
}

/** A record's (or a list's, when `any`) own string keys, listed once per call; none for a trap that throws.
 * @param {Reads} reads @param {unknown} value @param {boolean} [any] @returns {string[]} */
function keysOf(reads, value, any = false) {
  if (!(any ? isList(value) : isRecord(value))) return [];
  let keys = apply(mapGet, reads.k, [value]);
  if (keys !== undefined) return keys;
  keys = [];
  try {
    const all = ownKeys(/** @type {object} */ (value));
    for (let i = 0; i < all.length; i++) if (typeof all[i] === 'string') put(keys, keys.length, all[i]);
  } catch {
    keys = [];
  }
  apply(mapSet, reads.k, [value, keys]);
  return keys;
}

/** Sets key past any setter. @param {object} on @param {string | number} key @param {unknown} value */
function put(on, key, value) {
  defineProperty(on, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, enumerable: true,
    writable: true, configurable: true }));
}

/** The section's own frames. @param {Reads} reads @param {unknown} section */
const framesOf = (reads, section) => own(reads, own(reads, section, 'layout'), 'frames');

/** Whether `frames` stores frame `name`. @param {Reads} reads @param {unknown} frames @param {unknown} name */
const stored = (reads, frames, name) => slot(reads, frames, name)?.enumerable === true;

/** Whether `frame` is the reference frame. @param {Reads} reads @param {unknown} frame */
const isRef = (reads, frame) => own(reads, frame, 'ref') === true;

/** model/place.js isImpliedFrame on own data. @param {Reads} reads @param {unknown} frames @param {unknown} name */
const implied = (reads, frames, name) => name === 'compact' && !stored(reads, frames, name)
  && stored(reads, frames, 'wide') && isRef(reads, own(reads, frames, 'wide'));

/** The first own frame that is the reference, as [name, frame]; else undefined. @param {Reads} reads
 * @param {unknown} frames @returns {[string, unknown] | undefined} */
function refOf(reads, frames) {
  const keys = keysOf(reads, frames);
  for (let i = 0; i < keys.length; i++) {
    const frame = slot(reads, frames, keys[i]);
    if (frame !== null && frame.enumerable && isRef(reads, frame.value)) return [keys[i], frame.value];
  }
}

/** A list's own length when a safe integer from 0 to 2^32 - 1, else -1. @param {Reads} reads @param {unknown} list */
function lengthOf(reads, list) {
  const length = isList(list) ? slot(reads, list, 'length', true)?.value : -1;
  return typeof length === 'number' && isSafeInteger(length) && length >= 0 && length <= 0xffffffff ? length : -1;
}

/** compact-policy.js itemsOf through the cache: own data items below the own length, in index order.
 * @param {Reads} reads @param {unknown} list @returns {unknown[]} */
function itemsOf(reads, list) {
  const length = lengthOf(reads, list), keys = length > 0 ? keysOf(reads, list, true) : [];
  /** @type {number[]} */ const at = [];
  /** @type {unknown[]} */ const items = [];
  for (let i = 0; i < keys.length; i++) {
    const index = +keys[i];
    if (!isSafeInteger(index) || index < 0 || index >= length || '' + index !== keys[i]) continue;
    let k = at.length;
    for (; k > 0 && at[k - 1] > index; k--) put(at, k, at[k - 1]);
    put(at, k, index);
  }
  for (let i = 0; i < at.length; i++) {
    const item = own(reads, list, at[i], true);
    if (item !== undefined) put(items, items.length, item);
  }
  return items;
}

/** compact-policy.js numbersOf through the cache: a copy of `size` own numbers (finite when `finite`), else
 * undefined. @param {Reads} reads @param {unknown} list @param {number} size @param {boolean} finite */
function numbersOf(reads, list, size, finite) {
  if (lengthOf(reads, list) !== size) return undefined;
  /** @type {number[]} */ const out = [];
  for (let i = 0; i < size; i++) {
    const n = own(reads, list, i, true);
    if (typeof n !== 'number' || (finite && !isFiniteNumber(n))) return undefined;
    put(out, i, n);
  }
  return out;
}

/** The M0 suggestion from a copy of what compactSuggestion reads, made through the cache: block ids, and each
 * reference place's area and focal point. Two levels deep, so no cycle is walked; anything shared is read once.
 * @param {Reads} reads @param {unknown} section @param {unknown} ref @param {unknown} cols
 * @returns {Record<string, Place>} */
function suggestion(reads, section, ref, cols) {
  const blocks = itemsOf(reads, own(reads, section, 'blocks'));
  /** @type {{ id: string }[]} */ const ids = [];
  for (let i = 0; i < blocks.length; i++) {
    const id = own(reads, blocks[i], 'id', true);
    if (typeof id === 'string') put(ids, ids.length, { id });
  }
  const places = own(reads, ref, 'places'), keys = keysOf(reads, places);
  /** @type {Record<string, Place>} */ const kept = {};
  for (let i = 0; i < keys.length; i++) {
    const place = own(reads, places, keys[i]);
    const area = numbersOf(reads, own(reads, place, 'area', true), 4, true);
    if (area === undefined) continue;
    const focal = numbersOf(reads, own(reads, place, 'focal', true), 2, false);
    put(kept, keys[i], /** @type {Place} */ (focal === undefined ? { area } : { area, focal }));
  }
  return compactSuggestion(/** @type {Section} */ (/** @type {unknown} */ ({ blocks: ids })),
    /** @type {any} */ ({ places: kept }), /** @type {number} */ (cols));
}

/** Converts a seam 1 grid token name such as "token:row.m" to a CSS custom-property reference. */
export function tokenVar(/** @type {string | undefined} */ token, /** @type {string} */ fallback) {
  const m = typeof token === 'string' ? apply(exec, TOKEN_RE, [token]) : null;
  let key = m ? '' : fallback;
  if (m) for (let i = 0, name = m[1]; i < name.length; i++) key += name[i] === '.' ? '-' : name[i];
  return `var(--bark-grid-${key}, var(--agility-${key}))`;
}

/** Frame names `section` draws: the stored ones, and the compact frame a wide-only section implies (model/place.js). */
export function availableFrames(/** @type {Section | null} */ section) {
  const reads = fresh(), frames = framesOf(reads, section), keys = keysOf(reads, frames);
  /** @type {string[]} */ const names = [];
  for (let i = 0; i < keys.length; i++) if (stored(reads, frames, keys[i])) put(names, names.length, keys[i]);
  if (implied(reads, frames, 'compact')) put(names, names.length, 'compact');
  return names;
}

/** effectiveFrame on a per-call cache. @param {Reads} reads @param {unknown} section @param {string} frameName */
function effective(reads, section, frameName) {
  const frames = framesOf(reads, section);
  if (!frames) return frameName;
  if (stored(reads, frames, frameName) || implied(reads, frames, frameName)) return frameName;
  const ref = refOf(reads, frames);
  if (ref) return ref[0];
  const keys = keysOf(reads, frames);
  for (let i = 0; i < keys.length; i++) if (stored(reads, frames, keys[i])) return keys[i];
  return frameName;
}

/**
 * The effective frame name on `section`: `frameName` when present or implied (a wide-only section's compact frame),
 * else the `ref` frame, else the first frame. Rendering, chrome and placement ops all use this so a missing frame never
 * splits view from edits.
 * @param {Section | null} section @param {string} frameName @returns {string}
 */
export function effectiveFrame(section, frameName) {
  return effective(fresh(), section, frameName);
}

/** Block `id`'s own place in `places`, else undefined: an unplaced block named `constructor`, `toString` or
 * `__proto__` must not read the prototype's member as its place. @param {Record<string, Place>} places
 * @param {string} id @returns {Place | undefined} */
export const placeOf = (places, id) => /** @type {Place | undefined} */ (own(fresh(), places, id));

/**
 * The places to draw for `frameName`: the effective frame's own pinned places, or derived boxes from the reference
 * frame (seam 1 rule 3). The derived boxes are the M0 suggestion (compact-policy.js), which every edit in a derived
 * frame writes as its places, so pinning it moves nothing. The suggestion gets a copy of what it reads, made here,
 * so nothing is read twice.
 * @param {Section | null} section @param {string} frameName @returns {Record<string, Place>}
 */
export function resolvePlaces(section, frameName) {
  const reads = fresh(), frames = framesOf(reads, section);
  if (!frames) return {};
  const active = effective(reads, section, frameName);
  const frame = stored(reads, frames, active) ? own(reads, frames, active)
    : implied(reads, frames, active) ? { cols: COMPACT_COLS } : undefined;
  if (!frame) return {};
  const places = own(reads, frame, 'places');
  if (isRecord(places)) return /** @type {Record<string, Place>} */ (places);
  const ref = refOf(reads, frames);
  if (!ref) return {};
  return suggestion(reads, section, ref[1], own(reads, frame, 'cols'));
}
