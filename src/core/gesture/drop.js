// What a move and a resize share: the area a block has in a frame at the press, its drawn box on a snapshot, and the
// one `place` op a drop makes. Pure. Areas are [rowStart, colStart, rowEnd, colEnd] on grid lines, ends exclusive.
// The section, its frames and places, the derived boxes, the snapshot, the areas and the drop state are read as own
// enumerable data only: a getter, an inherited key, a hole or Array.prototype gives nothing, each (object, key) is
// read once per call, and a proxy trap that throws or a revoked proxy reads as nothing and throws nothing. No member a
// page could replace on a prototype or a global is leaned on: each is taken once, at load.
import { COMPACT_COLS } from '../../model/place.js';

const SavedMap = Map;
const SavedError = Error;
const mapGet = Map.prototype.get;
const mapSet = Map.prototype.set;
const mapHas = Map.prototype.has;
const apply = Reflect.apply;
const ownKeys = Reflect.ownKeys;
const describe = Object.getOwnPropertyDescriptor;
const defineProperty = Object.defineProperty;
const hasOwn = Object.hasOwn;
const isArray = Array.isArray;
const isSafeInteger = Number.isSafeInteger;

/** @typedef {import('../../geometry/snapshot.js').Snapshot} Snapshot */
/** @typedef {[number, number, number, number]} Area */
/** @typedef {{ x: number, y: number, width: number, height: number }} Box pixels, y from the grid's top */
/** @typedef {{ value: unknown, enumerable: boolean } | null} Entry */
/** @typedef {{ reads: Map<unknown, Map<string, Entry>>, lists: Map<unknown, unknown[] | null>,
 *   copies: Map<unknown, unknown> }} Call */

/** @returns {Call} */
const newCall = () => ({ reads: new SavedMap(), lists: new SavedMap(), copies: new SavedMap() });

const isObject = (/** @type {unknown} */ value) =>
  value !== null && (typeof value === 'object' || typeof value === 'function');

/** Array.isArray, taken at load; a revoked proxy is no list. @param {unknown} value */
function isList(value) {
  try {
    return isArray(value);
  } catch {
    return false;
  }
}

/** An own data property's value and whether it is enumerable, described once per call: a second read of the same
 * object and key, with 0 and "0" as one key, gives the first answer, so a stateful proxy cannot change it. A getter,
 * a missing key or a trap that throws gives null. @param {Call} call @param {unknown} value
 * @param {string | number} key @returns {Entry} */
function entryOf(call, value, key) {
  if (!isObject(value)) return null;
  const k = typeof key === 'number' ? '' + key : key;
  let seen = apply(mapGet, call.reads, [value]);
  if (seen === undefined) apply(mapSet, call.reads, [value, seen = new SavedMap()]);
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

/** An own enumerable data property, or undefined. @param {Call} call @param {unknown} value
 * @param {string | number} key */
function own(call, value, key) {
  const entry = entryOf(call, value, key);
  return entry !== null && entry.enumerable ? entry.value : undefined;
}

/** An own enumerable data property of a record (an object that is no list), or undefined. @param {Call} call
 * @param {unknown} value @param {string} key */
const field = (call, value, key) => isObject(value) && !isList(value) ? own(call, value, key) : undefined;

/** A number, or NaN for anything else, so arithmetic on a symbol or an object never throws or runs code.
 * @param {unknown} value */
const num = (value) => typeof value === 'number' ? value : NaN;

/** Defines value at key on an object made here, past any setter on a prototype. @param {object} target
 * @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  const slot = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  defineProperty(target, key, /** @type {PropertyDescriptor} */ (slot));
}

/** An array index, 0 to 2^32 - 2, written the one way String writes it, or -1. @param {unknown} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return isSafeInteger(index) && index >= 0 && index < 0xffffffff && `${index}` === key ? index : -1;
}

/** A copy of a list's own enumerable data items below its own `length`, each at its index, the length kept and holes
 * left as holes; null when it is no list, its length is no array length, or a trap throws. Read once per call: an
 * alias gives the same copy. The keys are read once and never looped up to the length. @param {Call} call
 * @param {unknown} list @returns {unknown[] | null} */
function itemsOf(call, list) {
  if (apply(mapHas, call.lists, [list])) return apply(mapGet, call.lists, [list]);
  /** @type {unknown[] | null} */ let items = null;
  try {
    const length = isList(list) ? entryOf(call, list, 'length')?.value : undefined;
    if (typeof length === 'number' && isSafeInteger(length) && length >= 0 && length <= 0xffffffff) {
      const keys = ownKeys(/** @type {object} */ (list)), copy = [];
      for (let i = 0; i < keys.length; i += 1) {
        const index = indexOf(keys[i]), entry = index >= 0 && index < length ? entryOf(call, list, index) : null;
        if (entry !== null && entry.enumerable) put(copy, index, entry.value);
      }
      defineProperty(copy, 'length', /** @type {PropertyDescriptor} */ ({ __proto__: null, value: length }));
      items = copy;
    }
  } catch {
    items = null;
  }
  apply(mapSet, call.lists, [list, items]);
  return items;
}

/** A copy of a value's own enumerable data, as structuredClone gives it for plain data: lists stay lists, records
 * become plain objects, and an alias or a cycle in the source is one in the copy. A function, a symbol, or an object a
 * trap makes unreadable is left out (undefined). @param {Call} call @param {unknown} value @returns {unknown} */
function copyData(call, value) {
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value === null || typeof value !== 'object') return value;
  if (apply(mapHas, call.copies, [value])) return apply(mapGet, call.copies, [value]);
  const list = isList(value), items = list ? itemsOf(call, value) : null;
  /** @type {any} */ let copy;
  /** @type {unknown[]} */ let keys;
  try {
    keys = list ? (items ? ownKeys(items) : null) : ownKeys(value);
  } catch {
    keys = null;
  }
  if (keys === null) {
    apply(mapSet, call.copies, [value, undefined]);
    return undefined;
  }
  copy = list ? [] : {};
  apply(mapSet, call.copies, [value, copy]);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (typeof key !== 'string' || (list && indexOf(key) < 0)) continue;
    const kept = copyData(call, list ? items[key] : own(call, value, key));
    if (kept !== undefined) put(copy, key, kept);
  }
  const length = list ? /** @type {PropertyDescriptor} */ ({ __proto__: null, value: items.length }) : null;
  if (length !== null) defineProperty(copy, 'length', length);
  return copy;
}

/** A name for an error message: a string as itself, anything else as 'that'. @param {unknown} value */
const named = (value) => typeof value === 'string' ? value : 'that';

/**
 * The block's area in the frame: its place in a pinned frame, or its derived box when the frame is derived. The
 * frame is a stored one, or the compact frame a section whose wide frame is the reference implies (model/place.js).
 * @param {any} section @param {string} frame @param {string} id @param {Record<string, { area: number[] }>} [derived]
 * @returns {Area}
 */
export function areaOf(section, frame, id, derived) {
  const call = newCall();
  const all = field(call, field(call, section, 'layout'), 'frames');
  const record = isObject(all) && !isList(all);
  const stored = record && typeof frame === 'string' && entryOf(call, all, frame)?.enumerable === true;
  const implied = record && !stored && frame === 'compact' && entryOf(call, all, 'wide')?.enumerable === true
    && field(call, field(call, all, 'wide'), 'ref') === true;
  const f = stored ? own(call, all, frame) : implied ? { cols: COMPACT_COLS } : undefined;
  if (!f) throw new SavedError(`${named(frame)} is not a frame of this section`);
  const pinned = own(call, f, 'places');
  const places = pinned ?? derived;
  const place = typeof id === 'string' ? own(call, places, id) : undefined;
  const area = place ? itemsOf(call, own(call, place, 'area')) : null;
  if (!area) {
    throw new SavedError(`${named(id)} has no place in ${named(frame)}${pinned ? '' : ': pass its derived boxes'}`);
  }
  return /** @type {Area} */ (area);
}

/**
 * Where an area draws while held: rows on a uniform pitch (the smallest row plus the gap), as the grid shows them.
 * @param {Snapshot} m @param {Area} area @returns {Box}
 */
export function boxOf(m, area) {
  const call = newCall();
  const r0 = num(own(call, area, 0)), c0 = num(own(call, area, 1));
  const r1 = num(own(call, area, 2)), c1 = num(own(call, area, 3));
  const pitch = num(own(call, m, 'pitch')), rg = num(own(call, m, 'rg'));
  const x = num(own(call, own(call, m, 'colStart'), c0 - 1));
  const end = num(own(call, own(call, m, 'colEnd'), c1 - 2));
  return { x, y: (r0 - 1) * pitch, width: end - x, height: (r1 - r0) * pitch - rg };
}

/**
 * The drop: one `place` op to the target, or null when the target is where the block started. A derived frame's
 * op carries a copy of its derived boxes, which pin it (docs/SEAMS.md seam 2 rule 1). A state whose start or target
 * is no list, or whose derived boxes cannot be read as data, makes no op either.
 * @param {{ sid: string, frame: string, id: string, orig: Area, target: Area, derived?: any }} state
 * @returns {import('../../ops/place.js').PlaceOp | null}
 */
export function dropOp(state) {
  const call = newCall();
  const orig = itemsOf(call, own(call, state, 'orig')), target = itemsOf(call, own(call, state, 'target'));
  if (orig === null || target === null) return null;
  let same = true;
  const keys = ownKeys(orig);
  for (let i = 0; i < keys.length && same; i += 1) {
    if (indexOf(keys[i]) >= 0) same = orig[keys[i]] === (hasOwn(target, keys[i]) ? target[keys[i]] : undefined);
  }
  if (same) return null;
  const derived = own(call, state, 'derived');
  const boxes = derived ? copyData(call, derived) : undefined;
  if (derived && boxes === undefined) return null;
  return /** @type {import('../../ops/place.js').PlaceOp} */ ({ op: 'place', section: own(call, state, 'sid'),
    frame: own(call, state, 'frame'), id: own(call, state, 'id'), area: target, ...(derived && { derived: boxes }) });
}
