// How big a saved page may be, and what a save too big to send says. A section and the page saved before it are read
// as own enumerable data only: a getter, a hidden or inherited key, a hole or Array.prototype gives nothing, each
// list, block, id and src is read once per call, and a proxy trap that throws or a revoked proxy holds nothing and
// throws nothing. No member a page could replace on a prototype is leaned on: each is taken once, at load.

const SavedMap = Map;
const mapGet = Map.prototype.get;
const mapSet = Map.prototype.set;
const mapHas = Map.prototype.has;
const apply = Reflect.apply;
const ownKeys = Reflect.ownKeys;
const describe = Object.getOwnPropertyDescriptor;
const hasOwn = Object.hasOwn;
const defineProperty = Object.defineProperty;
const isSafeInteger = Number.isSafeInteger;
const isArray = Array.isArray;
const charCodeAt = String.prototype.charCodeAt;
const stringify = JSON.stringify;
const encode = TextEncoder.prototype.encode;
const encoder = new TextEncoder();
const byteCount = /** @type {() => number} */ (describe(Object.getPrototypeOf(Uint8Array.prototype), 'length')?.get);

export const MAX_DRAFT_BYTES = 1024 * 1024;
// The server's 413. The editor shows DRAFT_SIZE_HELP for any 413, so only a script reads this, in the same words.
// The limit is 1 MiB, which is over 1 MB, so "over 1 MB" is true whenever a page is refused.
export const DRAFT_TOO_LARGE = 'The page is too big to save: over 1 MB.';
export const DRAFT_SIZE_HELP = `${DRAFT_TOO_LARGE} Use smaller images or shorten the page.`;
export const DRAFT_IMAGE_TOO_LARGE = 'This image is too big: with it, the page would be over 1 MB '
  + 'and can’t be saved. Choose a smaller image or paste a web address.';

/** The exact PUT body, so the inspector and the save count the same bytes. `missing` names bound fields the list
 * leaves out on purpose (field-ledger.js). JSON.stringify is taken at load, so a page that replaces it cannot make
 * a big page's body look small. */
export const draftPayload = (section, fields, rev, missing, values = undefined) =>
  stringify({ section, fields, rev, missing, values });

/** Whether the payload's UTF-8 bytes are over the limit. A payload that is not a string has none. A page that has
 * replaced TextEncoder's encode or a typed array's length cannot make a big page look small.
 * @param {unknown} payload */
export function draftTooLarge(payload) {
  if (typeof payload !== 'string') return false;
  return apply(byteCount, apply(encode, encoder, [payload]), []) > MAX_DRAFT_BYTES;
}

/** @typedef {Map<object, Map<string, unknown>>} Reads */

/** An own enumerable data property, read once per call: a second read of the same object and key gives the first
 * answer, so a stateful proxy cannot change it. A getter, a hidden or inherited key, or a trap that throws gives
 * undefined. @param {Reads} reads @param {unknown} value @param {string} key */
function ownValue(reads, value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  let seen = apply(mapGet, reads, [value]);
  if (seen === undefined) apply(mapSet, reads, [value, seen = new SavedMap()]);
  if (apply(mapHas, seen, [key])) return apply(mapGet, seen, [key]);
  let found;
  try {
    const entry = describe(value, key);
    found = entry !== undefined && entry.enumerable === true && hasOwn(entry, 'value') ? entry.value : undefined;
  } catch {
    found = undefined;
  }
  apply(mapSet, seen, [key, found]);
  return found;
}

/** An array index, 0 to 2^32 - 2, written the one way String writes it, or -1. @param {unknown} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return isSafeInteger(index) && index >= 0 && index < 0xffffffff && `${index}` === key ? index : -1;
}

/** A list's own items below its own `length`, in index order, skipping holes, accessors and Array.prototype; or null
 * when it is no list, its length is no array length, its keys are out of order, or a trap throws. The keys are read
 * once and never looped up to the length, so a length of 2^32 - 1 costs nothing. @param {unknown} list
 * @returns {unknown[] | null} */
function ownItems(list) {
  try {
    if (!isArray(list)) return null;
    const entry = describe(list, 'length');
    const length = entry !== undefined && hasOwn(entry, 'value') ? entry.value : -1;
    if (!isSafeInteger(length) || length < 0 || length > 0xffffffff) return null;
    const keys = ownKeys(list), count = keys.length;
    /** @type {unknown[]} */ const items = [];
    let last = -1, kept = 0;
    for (let i = 0; i < count; i++) {
      const index = indexOf(keys[i]);
      if (index < 0 || index >= length) continue;
      if (index <= last) return null;
      last = index;
      const item = describe(list, keys[i]);
      if (item === undefined || item.enumerable !== true || !hasOwn(item, 'value')) continue;
      const slot = { __proto__: null, value: item.value, enumerable: true, writable: true, configurable: true };
      defineProperty(items, kept++, /** @type {PropertyDescriptor} */ (slot));
    }
    return items;
  } catch {
    return null;
  }
}

/** A holder's `blocks`, read once per call: the same list twice gives the same items. @param {Reads} reads
 * @param {Map<unknown, unknown[] | null>} lists @param {unknown} holder */
function blocksOf(reads, lists, holder) {
  const list = ownValue(reads, holder, 'blocks');
  if (apply(mapHas, lists, [list])) return apply(mapGet, lists, [list]);
  const items = ownItems(list);
  apply(mapSet, lists, [list, items]);
  return items;
}

/** Whether `src` starts with `data:`, in any case, read by code unit. @param {string} src */
function isDataUrl(src) {
  if (src.length < 5) return false;
  const code = (/** @type {number} */ i) => apply(charCodeAt, src, [i]);
  return (code(0) | 32) === 100 && (code(1) | 32) === 97 && (code(2) | 32) === 116 && (code(3) | 32) === 97
    && code(4) === 58;
}

/** What a save too big to send says: the image's words when the page's change is a new embedded image, a `data:`
 * source no block of the same id had in the page saved before. A section whose blocks cannot be read gives the
 * page's words; a previous page whose blocks cannot be read had no sources. Never throws.
 * @param {unknown} section @param {unknown} previous */
export function tooLargeWords(section, previous) {
  /** @type {Reads} */ const reads = new SavedMap();
  /** @type {Map<unknown, unknown[] | null>} */ const lists = new SavedMap();
  const oldSources = new SavedMap();
  const before = blocksOf(reads, lists, previous);
  const count = before === null ? 0 : before.length;
  for (let i = 0; i < count; i++) {
    const block = /** @type {unknown[]} */ (before)[i];
    if (block === null || typeof block !== 'object') continue;
    apply(mapSet, oldSources, [ownValue(reads, block, 'id'), ownValue(reads, block, 'src')]);
  }
  const blocks = blocksOf(reads, lists, section);
  const total = blocks === null ? 0 : blocks.length;
  for (let i = 0; i < total; i++) {
    const block = /** @type {unknown[]} */ (blocks)[i];
    if (block === null || typeof block !== 'object') continue;
    const src = ownValue(reads, block, 'src');
    if (typeof src !== 'string' || !isDataUrl(src)) continue;
    if (src !== apply(mapGet, oldSources, [ownValue(reads, block, 'id')])) return DRAFT_IMAGE_TOO_LARGE;
  }
  return DRAFT_SIZE_HELP;
}
