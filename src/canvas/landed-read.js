// What landed-said.js reads of a section, as own data read once per call: each object's keys, and each key, are read
// once through a descriptor, so no getter runs, no prototype is reached, and a trap that throws (a revoked proxy
// too) leaves that value out. Lists come back tight or not at all: their index keys must number exactly their
// length. Every built-in is taken once at load and called through the saved Reflect.apply or Reflect.construct, so
// a page that replaces one, or plants a member or an index setter on a prototype, changes nothing here.
import { compactSuggestion } from '../geometry/compact-policy.js';
import { COMPACT_COLS } from '../model/place.js';

const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys;
const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, create = Object.create;
const hasOwn = Object.hasOwn, isArray = Array.isArray, finite = Number.isFinite, isSafeInteger = Number.isSafeInteger;
const ArrayCtor = Array, MapCtor = Map;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;

/** @typedef {Map<object, unknown>} Seen */

/** Defines `value` at `key` as plain data: no setter runs, `__proto__` stays a key.
 * @param {object} target @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  apply(define, undefined, [target, key, entry]);
}

/** A new tight list of `length` slots, built without Array.prototype. @param {number} length @returns {unknown[]} */
export const listOf = (length) => construct(ArrayCtor, [length]);

/** One read per call: the objects already copied, by original. @returns {Seen} */
export const seenMap = () => construct(MapCtor, []);

/** Array.isArray, but a revoked proxy is no list. @param {unknown} value */
export function isList(value) {
  try {
    return apply(isArray, undefined, [value]);
  } catch {
    return false;
  }
}

/** An array index written the one way String writes it. @param {string} key */
function indexOf(key) {
  const index = +key;
  const whole = apply(isSafeInteger, undefined, [index]) && index >= 0 && index < 0xffffffff;
  return whole && `${index}` === key ? index : -1;
}

/** The own data entries of `value`, each read once: enumerable keys of a record, every index of a list. Null when a
 * trap throws, a key is an accessor, or a list's indexes are not exactly 0 to its length - 1.
 * @param {object} value @param {boolean} list */
function entriesOf(value, list) {
  const keys = apply(ownKeys, undefined, [value]);
  /** @type {Record<number, { key: string, value: unknown }>} */ const entries = apply(create, undefined, [null]);
  let count = 0, top = -1, length = -1;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (typeof key !== 'string') continue;
    const entry = apply(describe, undefined, [value, key]);
    if (entry === undefined) continue;
    if (!apply(hasOwn, undefined, [entry, 'value'])) return null;
    const index = list ? indexOf(key) : -1;
    if (list && key === 'length') length = entry.value;
    if (list ? index < 0 : entry.enumerable !== true) continue;
    if (index > top) top = index;
    put(entries, count, { __proto__: null, key, value: entry.value });
    count += 1;
  }
  if (list && (!apply(isSafeInteger, undefined, [length]) || count !== length || top >= length)) return null;
  return { __proto__: null, entries, count, length };
}

/** A copy of `value`'s own data, read once per call in `seen`: records without a prototype, tight lists, and no
 * function. What cannot be read is undefined. @param {unknown} value @param {Seen} seen @returns {unknown} */
export function own(value, seen) {
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value === null || typeof value !== 'object') return value;
  if (apply(mapHas, seen, [value])) return apply(mapGet, seen, [value]);
  const list = isList(value);
  /** @type {ReturnType<typeof entriesOf>} */ let read = null;
  try {
    read = entriesOf(value, list);
  } catch {
    read = null;
  }
  const copy = read && (list ? listOf(read.length) : apply(create, undefined, [null]));
  apply(mapSet, seen, [value, copy ?? undefined]);
  if (!read || !copy) return undefined;
  for (let i = 0; i < read.count; i += 1) {
    const entry = read.entries[i];
    put(copy, list ? +entry.key : entry.key, own(entry.value, seen));
  }
  return copy;
}

/** A copied record, or one with nothing in it. @param {unknown} value @returns {Record<string, unknown>} */
export const record = (value) => value !== null && typeof value === 'object' && !isList(value)
  ? /** @type {Record<string, unknown>} */ (value) : apply(create, undefined, [null]);

/** A copied list, or an empty one. @param {unknown} value @returns {unknown[]} */
export const items = (value) => isList(value) ? /** @type {unknown[]} */ (value) : listOf(0);

/** `key` as an own member of copied record `value`. @param {unknown} value @param {string} key */
export const ownOf = (value, key) => apply(hasOwn, undefined, [record(value), key]);

/** A place's area, four finite numbers, else undefined. @param {unknown} place @returns {number[] | undefined} */
export function areaOf(place) {
  const area = /** @type {unknown[]} */ (record(place).area);
  if (!isList(area) || area.length !== 4) return undefined;
  for (let i = 0; i < 4; i += 1) if (typeof area[i] !== 'number' || !apply(finite, undefined, [area[i]])) return;
  return /** @type {number[]} */ (area);
}

/** The first frame name in `frames` whose frame is the reference, else undefined.
 * @param {Record<string, unknown>} frames */
function refName(frames) {
  const names = /** @type {string[]} */ (apply(ownKeys, undefined, [frames]));
  for (let i = 0; i < names.length; i += 1) if (record(frames[names[i]]).ref === true) return names[i];
  return undefined;
}

/** Where copied `section` places its blocks in `frame`, as frames.js resolvePlaces does, over copied data only.
 * @param {unknown} section @param {string} frame @returns {Record<string, unknown>} */
export function placesIn(section, frame) {
  const stored = record(record(section).layout).frames;
  if (stored === null || typeof stored !== 'object' || isList(stored)) return apply(create, undefined, [null]);
  const frames = record(stored), names = /** @type {string[]} */ (apply(ownKeys, undefined, [frames]));
  const implied = frame === 'compact' && !ownOf(frames, 'compact') && ownOf(frames, 'wide')
    && record(frames.wide).ref === true;
  const active = ownOf(frames, frame) || implied ? frame : refName(frames) ?? names[0] ?? frame;
  const at = ownOf(frames, active) ? frames[active] : implied ? { __proto__: null, cols: COMPACT_COLS } : undefined;
  if (!at) return apply(create, undefined, [null]);
  const places = record(at).places;
  if (places !== null && typeof places === 'object' && !isList(places)) return record(places);
  const ref = refName(frames);
  return ref === undefined ? apply(create, undefined, [null]) : compactSuggestion(
    /** @type {import('../model/types.js').Section} */ (section),
    /** @type {import('../model/types.js').Frame} */ (frames[ref]), /** @type {number} */ (record(at).cols));
}
