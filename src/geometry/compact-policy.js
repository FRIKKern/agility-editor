// The compact-frame policy the M0 number chose (docs/SEAMS.md seam 1 rule 3): both kill-test scores sit in the 50-80
// band, so a new compact frame starts pinned from the wide reading-order suggestion and the author edits it.
// compactSuggestion is the one suggestion the editor uses: the canvas and live page draw a derived frame with it, and
// every edit that pins a derived frame (seam 2 rule 1) writes it, so that frame is the one initCompactFrame starts.
// Inputs are read as own data: no getter or prototype supplies a value, each field and length is read once, a hostile
// proxy reads as no data, and built-ins are taken at load.
import { copyOwn } from '../model/own-data.js';
import { COMPACT_COLS, validateSection } from '../model/place.js';
import { suggestCompact } from './derive.js';

/** @typedef {import('../model/types.js').Frame} Frame */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {'derive' | 'pin-suggestion' | 'author-only'} CompactMode */

const describe = Object.getOwnPropertyDescriptor;
const hasOwn = Object.hasOwn;
const define = Object.defineProperty;
const create = Object.create;
const ownKeys = Reflect.ownKeys;
const isArray = Array.isArray;
const isFiniteNumber = Number.isFinite;
const isSafeInteger = Number.isSafeInteger;
const MAX_LENGTH = 0xffffffff;

export const M0_DEFAULT_POLICY = Object.freeze({
  baselineScore: 59.9,
  deriverScore: 56.7,
  deriveAbove: 80,
  suggestAbove: 50,
  defaultMode: 'pin-suggestion',
  compactCols: COMPACT_COLS,
});

/** Defines `value` at `key` as data, on a descriptor with no prototype; no setter runs.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
function put(target, key, value) {
  const entry = create(null);
  entry.value = value;
  entry.writable = true;
  entry.enumerable = true;
  entry.configurable = true;
  define(target, key, entry);
}

/** The own enumerable data value at `key`; a getter, a prototype or a throwing trap supplies none.
 * @param {unknown} value @param {PropertyKey} key @returns {any} */
function own(value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  try {
    const entry = describe(value, key);
    return entry !== undefined && hasOwn(entry, 'value') && entry.enumerable === true ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** Array.isArray, but a revoked proxy is no list. @param {unknown} value */
function isList(value) {
  try {
    return isArray(value);
  } catch {
    return false;
  }
}

/** A list's own length, read once, when it is a safe integer from 0 to 2^32 - 1; else -1. @param {unknown} list */
function lengthOf(list) {
  if (!isList(list)) return -1;
  try {
    const entry = describe(/** @type {object} */ (list), 'length');
    const length = entry !== undefined && hasOwn(entry, 'value') ? entry.value : -1;
    return isSafeInteger(length) && length >= 0 && length <= MAX_LENGTH ? length : -1;
  } catch {
    return -1;
  }
}

/** The own string keys of `value`, read once; none when a trap throws. @param {object} value */
function keysOf(value) {
  /** @type {PropertyKey[]} */ let keys;
  try {
    keys = ownKeys(value);
  } catch {
    return [];
  }
  /** @type {string[]} */ const out = [];
  for (let i = 0; i < keys.length; i += 1) if (typeof keys[i] === 'string') put(out, out.length, keys[i]);
  return out;
}

/** A list's own data items below its own length, in index order, dense: a hole, an accessor or Array.prototype
 * supplies none and shifts none. @param {unknown} list */
function itemsOf(list) {
  const length = lengthOf(list);
  /** @type {unknown[]} */ const items = [];
  if (length <= 0) return items;
  const keys = keysOf(/** @type {object} */ (list));
  /** @type {number[]} */ const at = [];
  for (let i = 0; i < keys.length; i += 1) {
    const index = +keys[i];
    if (!isSafeInteger(index) || index < 0 || index >= length || `${index}` !== keys[i]) continue;
    let k = at.length;
    for (; k > 0 && at[k - 1] > index; k -= 1) put(at, k, at[k - 1]);
    put(at, k, index);
  }
  for (let i = 0; i < at.length; i += 1) {
    const item = own(list, at[i]);
    if (item !== undefined) put(items, items.length, item);
  }
  return items;
}

/** A record's own enumerable data entries, in key order, when it is an object and no list; else null.
 * @param {unknown} value @returns {[string, unknown][] | null} */
function entriesOf(value) {
  if (value === null || typeof value !== 'object' || isList(value)) return null;
  const keys = keysOf(value);
  /** @type {[string, unknown][]} */ const out = [];
  for (let i = 0; i < keys.length; i += 1) {
    const item = own(value, keys[i]);
    if (item !== undefined) put(out, out.length, [keys[i], item]);
  }
  return out;
}

/** A copy of `value` when it is `size` own numbers (finite when `finite`), else undefined.
 * @param {unknown} value @param {number} size @param {boolean} finite @returns {number[] | undefined} */
function numbersOf(value, size, finite) {
  if (lengthOf(value) !== size) return undefined;
  /** @type {number[]} */ const out = [];
  for (let i = 0; i < size; i += 1) {
    const n = own(value, i);
    if (typeof n !== 'number' || (finite && !isFiniteNumber(n))) return undefined;
    put(out, i, n);
  }
  return out;
}

/** `cols` when it and its end line (cols + 1) are positive safe integers, else `fallback`.
 * @param {any} cols @param {number} fallback @returns {number} */
const colsOr = (cols, fallback) => isSafeInteger(cols) && cols >= 1 && isSafeInteger(cols + 1) ? cols : fallback;

/**
 * @param {number} agreementPct
 * @param {{ deriveAbove: number, suggestAbove: number }} [cutoffs]
 * @returns {CompactMode}
 */
export function chooseCompactMode(agreementPct, cutoffs = {
  deriveAbove: M0_DEFAULT_POLICY.deriveAbove,
  suggestAbove: M0_DEFAULT_POLICY.suggestAbove,
}) {
  if (!isFiniteNumber(agreementPct) || agreementPct < 0 || agreementPct > 100) {
    throw new RangeError('Agreement must be a finite number from 0 to 100');
  }
  const suggestAbove = own(cutoffs, 'suggestAbove');
  const deriveAbove = own(cutoffs, 'deriveAbove');
  if (!isFiniteNumber(suggestAbove) || !isFiniteNumber(deriveAbove) ||
    suggestAbove < 0 || suggestAbove > deriveAbove || deriveAbove > 100) {
    throw new RangeError('Cutoffs must satisfy 0 <= suggestAbove <= deriveAbove <= 100');
  }
  if (agreementPct >= deriveAbove) return 'derive';
  if (agreementPct >= suggestAbove) return 'pin-suggestion';
  return 'author-only';
}

/** @param {unknown} section */
function checkSection(section) {
  const fault = own(validateSection(/** @type {Section} */ (section)), 0);
  if (fault === undefined) return;
  const message = own(fault, 'message'), path = own(fault, 'path');
  const words = typeof message === 'string' ? message : 'invalid';
  throw new RangeError(`${words} (${typeof path === 'string' ? path : ''})`);
}

/**
 * The derived boxes of a compact frame of `cols` columns (else the M0 width) from the reference frame `wide`:
 * suggestCompact on a copy keyed so an id such as __proto__ still gets its own box. A block counts with an own string
 * id, a wide place with an area of four own finite lines, its focal point as two own numbers.
 * @param {Section} section @param {Frame | undefined} wide @param {number} cols @returns {Record<string, Place>}
 */
export function compactSuggestion(section, wide, cols) {
  const size = colsOr(cols, COMPACT_COLS);
  /** @type {Record<string, string>} */ const names = create(null);
  const blocks = itemsOf(own(section, 'blocks'));
  /** @type {{ id: string }[]} */ const keyed = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const id = own(blocks[i], 'id');
    if (typeof id !== 'string') continue;
    put(names, `:${id}`, id);
    put(keyed, keyed.length, { id: `:${id}` });
  }
  /** @type {Record<string, Place>} */ const places = create(null);
  const stored = entriesOf(own(wide, 'places')) ?? [];
  for (let i = 0; i < stored.length; i += 1) {
    const id = stored[i][0], place = stored[i][1];
    const area = numbersOf(own(place, 'area'), 4, true);
    if (area === undefined) continue;
    const focal = numbersOf(own(place, 'focal'), 2, false);
    put(names, `:${id}`, id);
    put(places, `:${id}`, focal === undefined ? { area } : { area, focal });
  }
  const suggestion = suggestCompact(/** @type {Section} */ ({ blocks: keyed }),
    /** @type {Frame} */ ({ cols: size, places }), size);
  /** @type {Record<string, Place>} */ const out = {};
  const keys = keysOf(suggestion);
  for (let i = 0; i < keys.length; i += 1) {
    const id = hasOwn(names, keys[i]) ? names[keys[i]] : undefined;
    const place = own(suggestion, keys[i]);
    if (id !== undefined && place !== undefined) put(out, id, place);
  }
  return out;
}

/**
 * @param {Section} section
 * @param {{ cols?: number, mode?: CompactMode, by?: string, reason?: string }} [options]
 */
export function initCompactFrame(section, options = {}) {
  const ownCols = own(options, 'cols'), ownMode = own(options, 'mode');
  const ownBy = own(options, 'by'), ownReason = own(options, 'reason');
  const cols = ownCols === undefined ? M0_DEFAULT_POLICY.compactCols : ownCols;
  const mode = ownMode === undefined ? M0_DEFAULT_POLICY.defaultMode : ownMode;
  const by = ownBy === undefined ? 'm0-default' : ownBy;
  const reason = ownReason === undefined ? 'starts pinned from the wide reading-order suggestion' : ownReason;
  /** @type {any} */ const nextSection = copyOwn(section);
  const frames = own(own(nextSection, 'layout'), 'frames');
  const wide = own(frames, 'wide');
  if (own(wide, 'ref') !== true) throw new RangeError('A wide frame with ref: true is required');
  if (colsOr(cols, 0) === 0) throw new RangeError('Compact cols must be a positive integer');
  checkSection(nextSection);

  const suggestion = compactSuggestion(nextSection, wide, cols);
  const pin = { by, reason };
  /** @type {Frame} */
  let compact;
  switch (mode) {
    case 'pin-suggestion': compact = { cols, pin, places: suggestion }; break;
    case 'derive': compact = { cols }; break;
    case 'author-only': compact = { cols, pin, places: {} }; break;
    default: throw new RangeError('Unknown compact mode');
  }
  put(frames, 'compact', compact);
  checkSection(nextSection);
  return { section: /** @type {Section} */ (nextSection), mode: /** @type {CompactMode} */ (mode), suggestion };
}

/**
 * A pinned frame's own places, then each block it lacks one row high below the last end line; else the suggestion.
 * A frame width that is no positive integer falls back to `cols`, then to the M0 width.
 * @param {Section} section
 * @param {number} [cols]
 * @returns {{ pinned: boolean, places: Record<string, Place> }}
 */
export function resolveCompactPlaces(section, cols = M0_DEFAULT_POLICY.compactCols) {
  const frames = own(own(section, 'layout'), 'frames');
  const wide = own(frames, 'wide'), compact = own(frames, 'compact');
  const stored = entriesOf(own(compact, 'places'));
  const size = colsOr(own(compact, 'cols'), colsOr(cols, COMPACT_COLS));
  if (stored === null) {
    return { pinned: false, places: compactSuggestion(section, own(wide, 'ref') === true ? wide : undefined, size) };
  }

  /** @type {Record<string, Place>} */ const places = {};
  /** @type {Record<string, true>} */ const seen = create(null);
  let row = 1;
  for (let i = 0; i < stored.length; i += 1) {
    const id = stored[i][0], place = stored[i][1];
    put(places, id, place);
    put(seen, id, true);
    const area = own(place, 'area');
    const end = lengthOf(area) === 4 ? own(area, 2) : undefined;
    if (isSafeInteger(end) && end > row) row = end;
  }
  const blocks = itemsOf(own(section, 'blocks'));
  for (let i = 0; i < blocks.length; i += 1) {
    const id = own(blocks[i], 'id');
    if (typeof id !== 'string' || hasOwn(seen, id)) continue;
    const next = row + 1;
    if (!isSafeInteger(next)) break;
    put(places, id, { area: [row, 1, next, size + 1] });
    put(seen, id, true);
    row = next;
  }
  return { pinned: true, places };
}
