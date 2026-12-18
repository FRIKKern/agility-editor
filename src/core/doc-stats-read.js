// What doc-stats.js reads from a source and its options, as own data, with every built-in it calls taken at load.
// Each object is read once per call: its own keys listed once and each key described once, into a copy that is
// memoised (before its values are copied) in a WeakMap, so an aliased or cyclic object is read once.
// Records copy onto a null prototype, so a planted Object.prototype member never supplies a value. A list copies only
// when its own `length` is a whole number from 0 to 2^32 - 1 and its own keys are exactly that many index keys below
// it plus `length`: a hole, an extra or a symbol key, an accessor item or a lying length makes it no value. A cycle or
// nesting past DEPTH is cut, so walking the copy always ends. A getter never runs, and an object a trap makes
// unreadable (a revoked or throwing proxy) copies as no value.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number, SavedString = String;
const SavedBoolean = Boolean, SavedRangeError = RangeError, SavedMath = Math, SavedWeakMap = WeakMap;
const SavedIntl = Intl, SavedSymbol = Symbol;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const create = SavedObject.create, hasOwn = SavedObject.hasOwn, freeze = SavedObject.freeze;
const prototypeOf = SavedObject.getPrototypeOf, isArray = SavedArray.isArray;
const isInteger = SavedNumber.isInteger, isSafeInteger = SavedNumber.isSafeInteger, isFinite = SavedNumber.isFinite;
const max = SavedMath.max, weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const weakHas = SavedWeakMap.prototype.has, charCodeAt = SavedString.prototype.charCodeAt;
const slice = SavedString.prototype.slice, segment = SavedIntl.Segmenter.prototype.segment;
const WORDS = construct(SavedIntl.Segmenter, ['en', { __proto__: null, granularity: 'word' }]);
const GRAPHEMES = construct(SavedIntl.Segmenter, ['en', { __proto__: null, granularity: 'grapheme' }]);
const PROBE = apply(segment, WORDS, ['']);
const segmentsIterator = prototypeOf(PROBE)[SavedSymbol.iterator];
const nextSegment = prototypeOf(apply(segmentsIterator, PROBE, [])).next;

/** How deep a copy goes; deeper values copy as no value, so no walk over a copy overflows the stack. */
const DEPTH = 512;

/** Saved built-ins doc-stats.js calls, so a page that replaces one later changes no estimate. */
export const saved = freeze({ __proto__: null, apply, isSafeInteger, max, truthy: SavedBoolean });

/** A RangeError, made by the saved constructor. @param {string} message @returns {RangeError} */
export const refusal = (message) => construct(SavedRangeError, [message]);

/** An empty record with no prototype, shared and frozen. */
export const EMPTY = freeze(create(null));

/** A fresh record with no prototype. @returns {Record<string, unknown>} */
export const newRecord = () => apply(create, undefined, [null]);

/** Defines `value` at `key` as plain data: no prototype setter runs and an inherited `get` cannot make it mixed.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** Array.isArray, but a revoked proxy is no list. @param {unknown} value @returns {value is unknown[]} */
export function isList(value) {
  try {
    return apply(isArray, undefined, [value]);
  } catch {
    return false;
  }
}

/** A record: an object that is no list. @param {unknown} value @returns {value is Record<string, unknown>} */
export const isRecord = (value) => value !== null && typeof value === 'object' && !isList(value);

/** A copied record, or EMPTY for anything else. @param {unknown} value @returns {Record<string, unknown>} */
export const record = (value) => isRecord(value) ? value : EMPTY;

/** An array index written the one way String writes it. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < 0xffffffff && `${index}` === key ? index : -1;
}

/** Own descriptors for each own key, listed once and described once; null when a trap throws.
 * @param {object} value @returns {{ keys: PropertyKey[], entries: (PropertyDescriptor | undefined)[] } | null} */
function entriesOf(value) {
  try {
    const keys = apply(ownKeys, undefined, [value]);
    /** @type {(PropertyDescriptor | undefined)[]} */ const entries = [];
    for (let i = 0; i < keys.length; i++) put(entries, i, apply(describe, undefined, [value, keys[i]]));
    return { keys, entries };
  } catch {
    return null;
  }
}

/** @param {PropertyDescriptor | undefined} entry */
const isData = (entry) => entry !== undefined && apply(hasOwn, undefined, [entry, 'value']);

/** The list's own items in index order when its keys and length agree exactly, else null. A loose read (of a value
 * this module built) lets a hole read as undefined. @param {PropertyKey[]} keys
 * @param {(PropertyDescriptor | undefined)[]} entries @param {boolean} loose */
function listItems(keys, entries, loose) {
  let length = -1, at = -1;
  for (let i = 0; i < keys.length; i++) if (keys[i] === 'length') at = i;
  if (at >= 0 && isData(entries[at])) length = /** @type {PropertyDescriptor} */ (entries[at]).value;
  if (!apply(isSafeInteger, undefined, [length]) || length < 0 || length > 0xffffffff) return null;
  if (!loose && keys.length !== length + 1) return null;
  /** @type {unknown[]} */ const items = [];
  for (let i = 0; loose && i < length; i++) put(items, i, undefined);
  let indexes = 0;
  for (let i = 0; i < keys.length; i++) {
    if (i === at) continue;
    const index = indexOf(keys[i]), entry = entries[i];
    if (index < 0 || index >= length || !isData(entry)) return null;
    put(items, index, /** @type {PropertyDescriptor} */ (entry).value);
    indexes++;
  }
  return loose || indexes === length ? items : null;
}

/** A per-call copier: own data only, each object read once, an alias kept as one copy. An object met again inside its
 * own copy (a cycle), or an alias whose kept height would reach past DEPTH where it is met, copies as no value there,
 * so no copy, shared chains included, nests past DEPTH and no walk over it recurses without end.
 * @param {boolean} [loose] whether a list may have holes (only for values doc-stats.js itself built) */
export function copier(loose = false) {
  /** @type {WeakMap<object, unknown>} */ const copies = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, boolean>} */ const open = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, number>} */ const heights = construct(SavedWeakMap, []);
  let height = 0; // The last copy's height: 0 for no object.
  /** @param {unknown} value @param {number} depth @returns {unknown} */
  function copy(value, depth) {
    height = 0;
    if (typeof value === 'function' || value === null || typeof value !== 'object') {
      return typeof value === 'function' ? undefined : value;
    }
    if (apply(weakGet, open, [value]) === true || depth > DEPTH) return undefined;
    if (apply(weakHas, copies, [value])) {
      const tall = apply(weakGet, heights, [value]) ?? 0;
      if (depth + tall - 1 > DEPTH) return undefined;
      height = tall;
      return apply(weakGet, copies, [value]);
    }
    const list = isList(value), read = entriesOf(value);
    const items = list && read !== null ? listItems(read.keys, read.entries, loose) : null;
    if (read === null || (list && items === null)) {
      apply(weakSet, copies, [value, undefined]);
      return undefined;
    }
    /** @type {unknown[] | Record<string, unknown>} */ const to = list ? [] : newRecord();
    apply(weakSet, copies, [value, to]);
    apply(weakSet, open, [value, true]);
    let tallest = 0;
    if (items !== null) {
      for (let i = 0; i < items.length; i++) {
        put(to, i, copy(items[i], depth + 1));
        if (height > tallest) tallest = height;
      }
    } else {
      for (let i = 0; i < read.keys.length; i++) {
        const key = read.keys[i], entry = read.entries[i];
        if (typeof key !== 'string' || !isData(entry) || /** @type {PropertyDescriptor} */ (entry).enumerable !== true)
          continue;
        put(to, key, copy(/** @type {PropertyDescriptor} */ (entry).value, depth + 1));
        if (height > tallest) tallest = height;
      }
    }
    apply(weakSet, open, [value, false]);
    apply(weakSet, heights, [value, tallest + 1]);
    height = tallest + 1;
    return to;
  }
  return (/** @type {unknown} */ value) => copy(value, 0);
}

/** @param {unknown} value @returns {string} */
export function plainText(value) {
  if (typeof value === 'string' || typeof value === 'boolean' || apply(isFinite, undefined, [value]))
    return SavedString(value);
  if (isList(value)) {
    let text = '';
    for (let i = 0; i < value.length; i++) text += plainText(value[i]);
    return text;
  }
  const data = record(value);
  if (isList(data.blocks)) {
    let text = '';
    for (let i = 0; i < data.blocks.length; i++) text += (i ? '\n' : '') + plainText(data.blocks[i]);
    return text;
  }
  const child = data.heading ?? data.text ?? data.content ?? data.body ?? data.inline ?? data.children;
  return child == null ? '' : plainText(child);
}

/** An option that is a positive safe integer, or its default when absent. @param {unknown} value
 * @param {number} fallback @param {string} name */
export function positive(value, fallback, name) {
  const given = value === undefined ? fallback : value;
  if (!apply(isSafeInteger, undefined, [given]) || /** @type {number} */ (given) < 1)
    throw refusal(`${name} must be a positive integer`);
  return /** @type {number} */ (given);
}

const ESCAPE_BYTES = { __proto__: null, 38: 5, 60: 4, 62: 4, 34: 6, 39: 5, 13: 5 };

/** UTF-8 bytes of `value` as escaped HTML character data (TextEncoder's count, a lone surrogate as U+FFFD), or 0
 * when it is no string. @param {unknown} value */
export function htmlBytes(value) {
  if (typeof value !== 'string') return 0;
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const code = apply(charCodeAt, value, [i]);
    const escaped = ESCAPE_BYTES[code];
    if (escaped !== undefined) bytes += escaped;
    else if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length
      && apply(charCodeAt, value, [i + 1]) >= 0xdc00 && apply(charCodeAt, value, [i + 1]) <= 0xdfff) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

/** The lines of `text`, split at CRLF, LF, CR, U+2028 and U+2029. @param {string} text @returns {string[]} */
export function linesOf(text) {
  /** @type {string[]} */ const lines = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const code = apply(charCodeAt, text, [i]);
    if (code !== 10 && code !== 13 && code !== 0x2028 && code !== 0x2029) continue;
    put(lines, lines.length, apply(slice, text, [start, i]));
    if (code === 13 && i + 1 < text.length && apply(charCodeAt, text, [i + 1]) === 10) i++;
    start = i + 1;
  }
  put(lines, lines.length, apply(slice, text, [start]));
  return lines;
}

/** The word-like segments and the graphemes in `text`, through the saved segmenters and iterator.
 * @param {string} text */
export function countSegments(text) {
  let words = 0, graphemes = 0;
  const wordIt = apply(segmentsIterator, apply(segment, WORDS, [text]), []);
  for (let step = apply(nextSegment, wordIt, []); step.done !== true; step = apply(nextSegment, wordIt, [])) {
    if (step.value.isWordLike === true) words++;
  }
  const graphemeIt = apply(segmentsIterator, apply(segment, GRAPHEMES, [text]), []);
  for (let step = apply(nextSegment, graphemeIt, []); step.done !== true; step = apply(nextSegment, graphemeIt, [])) {
    graphemes++;
  }
  return { words, graphemes };
}
