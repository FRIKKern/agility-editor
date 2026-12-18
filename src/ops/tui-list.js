// How Terminal draws a list block inside its pane: one row per item starting at the pane's indent with its marker
// ("•", "3.", "☐"), the words wrapping at spaces under the words (a hanging indent), and nested lists under their
// item's words. Numbers are padded to the widest in their list so the words line up. The frame check knows the items,
// so it reads the list's rows by matching them (tui-frame-check.js).
// Markers and numbering come from the reader Web and Email share (list-items.js); a bound list draws no rows here.
// A pane, a list and its items are read as own data, each object described once per call, with every built-in taken
// at module load: no getter, setter or prototype member runs or supplies a value, and a hostile proxy is no data.
import { listMarker, listOf } from '../model/list-items.js';
import { width, wrap } from './tui-cells.js';

/** @typedef {import('../model/list-items.js').List} List */
/** @typedef {{ list: boolean, length: number, data: Record<string, unknown>, items: [number, unknown][] }} Own */
/** @typedef {(value: unknown) => Own} Reader */

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Object.getOwnPropertyDescriptor;
const define = Object.defineProperty, hasOwn = Object.hasOwn, isArray = Array.isArray, max = Math.max;
const isSafeInteger = Number.isSafeInteger, SavedMap = Map;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const mapDelete = Map.prototype.delete;
const padEnd = String.prototype.padEnd, repeat = String.prototype.repeat, trimEnd = String.prototype.trimEnd;
/** @type {Own} */
const NO_DATA = Object.freeze({ __proto__: null, list: false, length: 0, data: Object.freeze({ __proto__: null }),
  items: /** @type {[number, unknown][]} */ (/** @type {unknown} */ (Object.freeze([]))) });

/** Defines `value` at `key` as plain data, so no prototype setter runs. @param {object} target
 * @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  define(target, key, /** @type {PropertyDescriptor} */
    ({ __proto__: null, value, writable: true, enumerable: true, configurable: true }));
}

/** An array index, written the one way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return isSafeInteger(index) && index >= 0 && index < 0xffffffff && '' + index === key ? index : -1;
}

/** One pass over the value's own string keys, each described once (a list's `length` too); accessors and hidden keys
 * supply nothing. A list keeps its own indexes below its own length, in order. A trap's throw is no data.
 * @param {object} value @returns {Own} */
function describeAll(value) {
  /** @type {Record<string, unknown>} */ const data = { __proto__: null };
  /** @type {[number, unknown][]} */ const found = [];
  let list = false, length = -1;
  try {
    list = isArray(value);
    const keys = ownKeys(value);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i], index = list && typeof key === 'string' ? indexOf(key) : -1;
      if (typeof key !== 'string' || (list && key !== 'length' && index < 0)) continue;
      const field = describe(value, key);
      if (field === undefined || !hasOwn(field, 'value')) continue;
      if (list && key === 'length') length = field.value;
      else if (field.enumerable !== true) continue;
      else if (!list) put(data, key, field.value);
      else {
        let at = found.length;
        for (; at > 0 && found[at - 1][0] > index; at -= 1) put(found, at, found[at - 1]);
        put(found, at, [index, field.value]);
      }
    }
  } catch {
    return NO_DATA;
  }
  if (!list) return { list, length: 0, data, items: found };
  if (!isSafeInteger(length) || length < 0 || length > 0xffffffff) length = 0;
  /** @type {[number, unknown][]} */ const items = [];
  for (let i = 0; i < found.length && found[i][0] < length; i += 1) put(items, i, found[i]);
  return { list, length, data: NO_DATA.data, items };
}

/** A reader for one call: each object is described once, however often it is met. @returns {Reader} */
function reader() {
  const seen = new SavedMap();
  return (value) => {
    if (value === null || typeof value !== 'object') return NO_DATA;
    let found = apply(mapGet, seen, [value]);
    if (found === undefined) apply(mapSet, seen, [value, found = describeAll(value)]);
    return found;
  };
}

/** A record's own data, or null for a list, no object or no data. @param {Reader} read @param {unknown} value */
function recordOf(read, value) {
  const found = read(value);
  return found === NO_DATA || found.list ? null : found.data;
}

/** A copy of the value's own data for a helper to read, built from one description of each object: records have no
 * prototype, lists keep their holes and length, a function is left out and a shared object stays shared.
 * @param {Reader} read @param {unknown} value */
function snapshot(read, value) {
  const copies = new SavedMap();
  /** @type {object[]} */ const work = [];
  /** @param {unknown} from */
  const take = (from) => {
    if (typeof from === 'function') return undefined;
    if (from === null || typeof from !== 'object') return from;
    let to = apply(mapGet, copies, [from]);
    if (to === undefined) {
      apply(mapSet, copies, [from, to = read(from).list ? [] : { __proto__: null }]);
      put(work, work.length, from);
    }
    return to;
  };
  const root = take(value);
  while (work.length > 0) {
    const from = work[work.length - 1], found = read(from), to = apply(mapGet, copies, [from]);
    work.length -= 1;
    for (let i = 0; i < found.items.length; i += 1) put(to, found.items[i][0], take(found.items[i][1]));
    if (found.list) define(to, 'length', /** @type {PropertyDescriptor} */ ({ __proto__: null, value: found.length }));
    const keys = found.list ? [] : ownKeys(found.data);
    for (let i = 0; i < keys.length; i += 1) {
      const key = /** @type {string} */ (keys[i]), kept = take(found.data[key]);
      if (kept !== undefined) put(to, key, kept);
    }
  }
  return root;
}

/** Appends a list's rows. A list already being drawn above draws none again.
 * @param {Reader} read @param {Map<unknown, true>} path @param {unknown} list @param {number} cols
 * @param {number} indent @param {number} level @param {string[]} out */
function rows(read, path, list, cols, indent, level, out) {
  const data = recordOf(read, list);
  if (!data || apply(mapHas, path, [list])) return;
  apply(mapSet, path, [list, true]);
  const stored = read(data.items), checks = [];
  /** @type {[number, Record<string, unknown>][]} */ const items = [];
  for (let i = 0; i < stored.items.length; i += 1) {
    const index = stored.items[i][0], item = recordOf(read, stored.items[i][1]);
    if (!item) continue;
    put(items, items.length, [index, item]);
    put(checks, index, { __proto__: null, checked: item.checked });
  }
  define(checks, 'length', /** @type {PropertyDescriptor} */ ({ __proto__: null, value: stored.length }));
  const shown = { __proto__: null, ordered: data.ordered, start: data.start, task: data.task, items: checks };
  /** @type {string[]} */ const markers = [];
  let hang = 0;
  for (let i = 0; i < items.length; i += 1) {
    put(markers, i, listMarker(/** @type {List} */ (/** @type {unknown} */ (shown)), items[i][0], level));
    hang = max(hang, width(markers[i]));
  }
  hang += 1;
  const lead = indent + hang < cols ? indent : 0, room = max(1, cols - lead - hang);
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i][1], text = typeof item.text === 'string' ? item.text : '';
    const marker = apply(padEnd, markers[i], [markers[i].length + hang - width(markers[i])]);
    const lines = wrap(text, room);
    for (let j = 0; j < lines.length; j += 1) {
      const row = apply(repeat, ' ', [lead]) + (j ? apply(repeat, ' ', [hang]) : marker) + lines[j];
      put(out, out.length, apply(trimEnd, row, []));
    }
    const nested = read(item.lists).items;
    for (let j = 0; j < nested.length; j += 1) rows(read, path, nested[j][1], cols, lead + hang, level + 1, out);
  }
  apply(mapDelete, path, [list]);
}

/**
 * The list rows, each at most `cols` cells and without trailing spaces. When nesting leaves no room for words, the
 * nested list starts at the pane's edge again rather than running past it.
 * @param {List} list @param {number} cols @returns {string[]}
 */
export function listRows(list, cols, indent = 0, level = 0) {
  /** @type {string[]} */ const out = [];
  rows(reader(), new SavedMap(), list, cols, indent, level, out);
  return out;
}

/** The list a pane draws, or undefined. @param {{ block?: unknown }} node */
export function paneList(node) {
  const read = reader(), pane = recordOf(read, node);
  return (pane && listOf(snapshot(read, pane.block))) ?? undefined;
}
