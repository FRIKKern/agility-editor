// The one read of the evidence a Tier 1 report is built from. It runs beside page code that may replace a Reflect,
// Object, Array, Number, String or RegExp member, or plant a getter, setter or key on Object.prototype or
// Array.prototype, so every built-in it uses is taken here, at load, and called through the saved Reflect.apply.
// Each object's keys are read once and each key's descriptor once: no getter runs, no prototype supplies a value and
// a proxy cannot answer twice. A list's own `length` must be a whole number from 0 to 2^32 - 1, and an index at or
// past it refuses the list, so a proxy cannot hide items behind a short length. A trap that throws makes that value
// unreadable, and what it threw is never touched.
import { auditTuiFocus } from './tui-flow.js';

const apply = Reflect.apply, define = Reflect.defineProperty, ownKeys = Reflect.ownKeys;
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

/** `value` read once as own data; a value that is no object, or one a trap makes unreadable, has none.
 * @param {unknown} value @returns {Own} */
export function readOwn(value) {
  /** @type {Record<string, unknown>} */ const data = { __proto__: null };
  /** @type {string[]} */ const keys = [];
  const own = { data, keys };
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return own;
  /** @type {Record<string, unknown>} */ const read = { __proto__: null };
  /** @type {string[]} */ const shown = [];
  try {
    const all = apply(ownKeys, undefined, [value]);
    for (let i = 0; i < all.length; i++) {
      const key = all[i];
      if (typeof key !== 'string') continue;
      const slot = apply(describe, undefined, [value, key]);
      if (slot === undefined || !apply(hasOwn, undefined, [slot, 'value'])) continue;
      put(read, key, slot.value);
      if (slot.enumerable === true) append(shown, key);
    }
  } catch {
    return own;
  }
  return { data: read, keys: shown };
}

/** A plain object holding the enumerable own data read, as `{ ...value }` gives without running a getter.
 * @param {Own} own @returns {Record<string, unknown>} */
export function plain(own) {
  /** @type {Record<string, unknown>} */ const copy = {};
  for (let i = 0; i < own.keys.length; i++) put(copy, own.keys[i], own.data[own.keys[i]]);
  return copy;
}

/** A list read once: its length, how many indices it holds, and those items in a record with no prototype, so a
 * hole reads undefined and never Array.prototype's item. @typedef {{ length: number, count: number,
 *   items: Record<string, unknown> }} List */

/** An array index written the one way String writes it. @param {string} key */
function isIndex(key) {
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && `${index}` === key;
}

/** `value` read once as a list, or null when it is no list, its length is no whole number from 0 to 2^32 - 1, an
 * index sits at or past that length, an item is an accessor, or a trap throws. @param {unknown} value
 * @returns {List | null} */
export function readList(value) {
  if (value === null || typeof value !== 'object') return null;
  try {
    if (!apply(isArray, undefined, [value])) return null;
    const slot = apply(describe, undefined, [value, 'length']);
    const length = slot !== undefined && apply(hasOwn, undefined, [slot, 'value']) ? slot.value : -1;
    if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH)
      return null;
    const keys = apply(ownKeys, undefined, [value]);
    /** @type {Record<string, unknown>} */ const items = { __proto__: null };
    let count = 0;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string' || !isIndex(key)) continue;
      if (+key >= length) return null;
      const entry = apply(describe, undefined, [value, key]);
      if (entry === undefined || !apply(hasOwn, undefined, [entry, 'value'])) return null;
      put(items, key, entry.value);
      count++;
    }
    return { length, count, items };
  } catch {
    return null;
  }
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
  if (order.count !== order.length) return null;
  /** @type {unknown[]} */ const stops = [];
  for (let i = 0; i < order.length; i++) append(stops, itemAt(order, i));
  try {
    return auditTuiFocus(/** @type {import('./tui-flow-data.js').FlowPlan} */ (/** @type {unknown} */ (
      { __proto__: null, focusOrder: stops, focusLinks: links })));
  } catch {
    return null;
  }
}
