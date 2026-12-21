// The one read of the evidence a Tier 1 report is built from. It runs beside page code that may replace a Reflect,
// Object, Array, Number, String or RegExp member, or plant a getter, setter or key on Object.prototype or
// Array.prototype, so every built-in it uses is taken here, at load, and called through the saved Reflect.apply.
// Each object's keys are read once per call and each key's descriptor once: no getter runs, no prototype supplies
// a value and a proxy cannot answer twice. A list's own `length` must be a whole number from 0 to 2^32 - 1 and its
// own indices exactly 0 to length - 1, so a proxy cannot hide items behind a short length. A trap that throws makes
// that value unreadable, and what it threw is never touched.
import { auditTuiFocus } from './tui-flow.js';

const apply = Reflect.apply, construct = Reflect.construct, define = Reflect.defineProperty;
const ownKeys = Reflect.ownKeys, SavedWeakMap = WeakMap;
const weakGet = WeakMap.prototype.get, weakSet = WeakMap.prototype.set;
const describe = Reflect.getOwnPropertyDescriptor, hasOwn = Object.hasOwn, isArray = Array.isArray;
const isInteger = Number.isInteger, toText = String, exec = RegExp.prototype.exec;
const slice = String.prototype.slice, trim = String.prototype.trim;
const MAX_LENGTH = 0xffffffff;
// Terminal controls, format characters and line ends, which a summary line never carries.
const CONTROLS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu;

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}

/** Appends `value` to a list built here. @template T @param {T[]} list @param {T} value */
export const append = (list, value) => put(list, list.length, value);

/** The own data of a value read once: `data` holds every own string-keyed data property (no prototype), `keys` the
 * enumerable ones in order, as a spread copies them.
 * @typedef {{ data: Record<string, unknown>, keys: string[] }} Own */
/** A list read once: its length and its items, every index below it, in a record with no prototype.
 * @typedef {{ length: number, items: Record<string, unknown> }} List */
/** One object read once. @typedef {Own & { list: boolean, readable: boolean, accessorIndex: boolean }} Snapshot */

// The objects one call has read, so an object or proxy met twice (an alias, a repeated finding) is read at most once.
/** @type {WeakMap<object, Snapshot> | null} */ let memo = null;
let depth = 0;

/** Runs `read` with one memo for the whole call, nested calls included. @template T @param {() => T} read
 * @returns {T} */
export function oneCall(read) {
  if (depth++ === 0) memo = construct(SavedWeakMap, []);
  try {
    return read();
  } finally {
    if (--depth === 0) memo = null;
  }
}

/** An array index written the one way String writes it. @param {string} key */
function isIndex(key) {
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && `${index}` === key;
}

/** `value` read once: whether it is a list, then its keys, then each key's descriptor. @param {object} value
 * @returns {Snapshot} */
function snapshot(value) {
  const known = memo === null ? undefined : apply(weakGet, memo, [value]);
  if (known !== undefined) return known;
  /** @type {Snapshot} */
  let read = { data: { __proto__: null }, keys: [], list: false, readable: false, accessorIndex: false };
  try {
    const list = apply(isArray, undefined, [value]), all = apply(ownKeys, undefined, [value]);
    /** @type {Record<string, unknown>} */ const data = { __proto__: null };
    /** @type {string[]} */ const keys = [];
    let accessorIndex = false;
    for (let i = 0; i < all.length; i++) {
      const key = all[i];
      if (typeof key !== 'string') continue;
      const slot = apply(describe, undefined, [value, key]);
      if (slot === undefined) continue;
      if (!apply(hasOwn, undefined, [slot, 'value'])) {
        accessorIndex = accessorIndex || isIndex(key);
        continue;
      }
      put(data, key, slot.value);
      if (slot.enumerable === true) append(keys, key);
    }
    read = { data, keys, list, readable: true, accessorIndex };
  } catch {
    // Unreadable: no data, and no list.
  }
  if (memo !== null) apply(weakSet, memo, [value, read]);
  return read;
}

/** `value` read once as own data; a value that is no object, or one a trap makes unreadable, has none.
 * @param {unknown} value @returns {Own} */
export function readOwn(value) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
    return { data: { __proto__: null }, keys: [] };
  }
  const read = snapshot(value);
  return { data: read.data, keys: read.keys };
}

/** A plain object holding the enumerable own data read, as `{ ...value }` gives without running a getter.
 * @param {Own} own @returns {Record<string, unknown>} */
export function plain(own) {
  /** @type {Record<string, unknown>} */ const copy = {};
  for (let i = 0; i < own.keys.length; i++) put(copy, own.keys[i], own.data[own.keys[i]]);
  return copy;
}

/** `value` read once as a dense list, or null when it is no list, its own length is no whole number from 0 to
 * 2^32 - 1, an index is missing, an accessor, or at or past that length, or a trap throws. Only a list whose own
 * indices are exactly 0 to length - 1 is read, so a huge sparse length never runs a long loop.
 * @param {unknown} value @returns {List | null} */
export function readList(value) {
  if (value === null || typeof value !== 'object') return null;
  const read = snapshot(value);
  if (!read.readable || !read.list || read.accessorIndex || !apply(hasOwn, undefined, [read.data, 'length']))
    return null;
  const length = read.data.length;
  if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH)
    return null;
  const keys = apply(ownKeys, undefined, [read.data]);
  let count = 0;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key !== 'string' || !isIndex(key)) continue;
    if (+key >= length) return null;
    count++;
  }
  return count === length ? { length, items: read.data } : null;
}

/** The list's item at `index`; a hole is undefined. @param {List} list @param {number} index */
export const itemAt = (list, index) => list.items[`${index}`];

/** A value as text without running any of its code: a primitive as String gives it, an object as a plain object
 * prints, so a record with no prototype or a hostile toString never throws. @param {unknown} value */
export function text(value) {
  if (typeof value === 'string') return value;
  return value !== null && (typeof value === 'object' || typeof value === 'function') ? '[object Object]'
    : apply(toText, undefined, [value]);
}

/** The document stats read once: each part, and whether they hold a report. @typedef {{ ok: boolean, web: Own,
 *   fields: Own, mail: unknown, tui: unknown, over: List | null }} Stats */

/** Whether a primitive is above zero, as `>` says; an object never runs a valueOf here. @param {unknown} value */
const positive = (value) => (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'string'
  || typeof value === 'boolean') && /** @type {number} */ (value) > 0;

/** The stats, each part read once. @param {unknown} value @returns {Stats} */
export function readStats(value) {
  const stats = readOwn(value).data, web = readOwn(stats.web), fields = web.data.fields;
  const over = readList(stats.overBudget);
  const ok = positive(web.data.blocks) && !!(fields && stats.mail && stats.tui) && over !== null;
  return { ok, web, fields: readOwn(fields), mail: stats.mail, tui: stats.tui, over };
}

/** A nonempty revision id, else null. @param {unknown} value */
export const revisionId = (value) => typeof value === 'string' && apply(trim, value, []) ? value : null;

/** The line with each run of controls, format characters and line ends as one space. @param {string} line */
export function oneLine(line) {
  let out = '', from = 0;
  CONTROLS.lastIndex = 0;
  for (let m = apply(exec, CONTROLS, [line]); m !== null; m = apply(exec, CONTROLS, [line])) {
    out += `${apply(slice, line, [from, m.index])} `;
    from = m.index + m[0].length;
  }
  return out + apply(slice, line, [from, line.length]);
}

/** The terminal's own focus findings for a focus order read once, or null when the plan cannot be audited.
 * @param {List} order @param {unknown} links */
export function focusFindings(order, links) {
  /** @type {unknown[]} */ const stops = [];
  for (let i = 0; i < order.length; i++) append(stops, itemAt(order, i));
  try {
    return auditTuiFocus(/** @type {import('./tui-flow-data.js').FlowPlan} */ (/** @type {unknown} */ (
      { __proto__: null, focusOrder: stops, focusLinks: links })));
  } catch {
    return null;
  }
}
