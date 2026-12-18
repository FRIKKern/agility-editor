// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/drag-copy.js
// Alt (Option) held at a block's press makes the drag a copy: on the let go each moved block stays where it was, and
// a copy of it lands where the drag left it, with a new id, at the front, and the copies are selected. A group copies
// every member, keeping their places relative to each other. Ours, not read on the oracle.
// The moves, each move and the effects are read as own enumerable data only: a getter, a hidden or inherited key, a
// hole or Array.prototype gives nothing, each (object, key) is read once per call, and a proxy trap that throws or a
// revoked proxy holds nothing and throws nothing. No member a page could replace on a prototype is leaned on: each
// is taken once, at load.
export const DRAG_COPY_LABEL = 'Duplicated a block by dragging';

const SavedMap = Map;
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

/** @typedef {{ value: unknown, enumerable: boolean } | null} Entry */
/** @typedef {Map<unknown, Map<string, Entry>>} Reads */

/** An own data property's value and whether it is enumerable, described once per call: a second read of the same
 * object and key, with 0 and "0" as one key, gives the first answer, so a stateful proxy cannot change it. A getter,
 * a missing key or a trap that throws gives null. @param {Reads} reads @param {unknown} value
 * @param {string | number} key @returns {Entry} */
function entryOf(reads, value, key) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return null;
  const k = typeof key === 'number' ? '' + key : key;
  let seen = apply(mapGet, reads, [value]);
  if (seen === undefined) apply(mapSet, reads, [value, seen = new SavedMap()]);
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

/** An own enumerable data property, or undefined. @param {Reads} reads @param {unknown} value @param {string} key */
function ownValue(reads, value, key) {
  const entry = entryOf(reads, value, key);
  return entry !== null && entry.enumerable ? entry.value : undefined;
}

/** An array index, 0 to 2^32 - 2, written the one way String writes it, or -1. @param {unknown} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return isSafeInteger(index) && index >= 0 && index < 0xffffffff && `${index}` === key ? index : -1;
}

/** Puts value at the end of a list made here, past any setter on Array.prototype. @param {unknown[]} list
 * @param {number} at @param {unknown} value */
function put(list, at, value) {
  const slot = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  defineProperty(list, at, /** @type {PropertyDescriptor} */ (slot));
}

/** A list's own items below its own `length`, in index order, skipping holes, accessors and Array.prototype; empty
 * when it is no list, its length is no array length, its keys are out of order, or a trap throws. The keys are read
 * once and never looped up to the length, so a length of 2^32 - 1 costs nothing. @param {Reads} reads
 * @param {unknown} list @returns {unknown[]} */
function ownItems(reads, list) {
  /** @type {unknown[]} */ const items = [];
  try {
    if (!isArray(list)) return items;
    const length = entryOf(reads, list, 'length')?.value;
    if (typeof length !== 'number' || !isSafeInteger(length) || length < 0 || length > 0xffffffff) return items;
    const keys = ownKeys(/** @type {object} */ (list)), count = keys.length;
    /** @type {unknown[]} */ const kept = [];
    let last = -1, n = 0;
    for (let i = 0; i < count; i++) {
      const index = indexOf(keys[i]);
      if (index < 0 || index >= length) continue;
      if (index <= last) return items;
      last = index;
      const entry = entryOf(reads, list, index);
      if (entry !== null && entry.enumerable) put(kept, n++, entry.value);
    }
    return kept;
  } catch {
    return items;
  }
}

// moves: the held block first, then the group's other members, each { id, target } (target null: it stays put).
// copy(id, suffix) adds a copy of the block and returns its id; place(id, area) puts it at area, in front of the rest.
// Returns the selection: the held block's copy, the others' copies with it. A move with no string id is no move;
// effects with no own copy function copy nothing, and with no own place function place nothing. Never throws on its
// input; an effect that throws still throws.
/**
 * @param {string} sid @param {{ id: string, target: unknown }[]} moves
 * @param {{ copy: (id: string, suffix: string) => string, place: (id: string, area: any) => void }} effects
 * @returns {{ sid: string, bid: string, more?: string[] }}
 */
export function dropCopies(sid, moves, effects) {
  /** @type {Reads} */ const reads = new SavedMap();
  const copy = ownValue(reads, effects, 'copy');
  const place = ownValue(reads, effects, 'place');
  const listed = typeof copy === 'function' ? ownItems(reads, moves) : [];
  /** @type {{ id: string, target: unknown }[]} */ const kept = [];
  let count = 0;
  for (let i = 0; i < listed.length; i++) {
    const id = ownValue(reads, listed[i], 'id');
    if (typeof id !== 'string') continue;
    put(kept, count++, { __proto__: null, id, target: ownValue(reads, listed[i], 'target') });
  }
  /** @type {string[]} */ const more = [];
  let bid, others = 0;
  for (let n = 0; n < count; n++) {
    const { id, target } = kept[n];
    const cid = apply(/** @type {Function} */ (copy), undefined, [id, count > 1 ? `-${n}` : '']);
    if (target && typeof place === 'function') apply(place, undefined, [cid, target]);
    if (n === 0) bid = cid;
    else put(more, others++, cid);
  }
  return others > 0 ? { sid, bid, more } : { sid, bid };
}
