// Own-data reads for outline.js. A document, frame, outline or bounds object is read as own enumerable data, each
// (object, key) and key list asked once per call, so a shared object answers the same each time: no getter, iterator
// or prototype supplies a value, and a proxy whose trap throws, or a revoked one, reads as absent data. Built-ins are
// taken at load and called through the saved Reflect.apply or Reflect.construct, so a page that replaces one later
// changes nothing.
const GLOBAL = globalThis;
const { apply, construct, defineProperty, ownKeys } = GLOBAL.Reflect;
const { getOwnPropertyDescriptor: describe, hasOwn } = GLOBAL.Object, isArray = GLOBAL.Array.isArray;
const { isFinite: finite, isInteger: integer } = GLOBAL.Number, { min, max, round } = GLOBAL.Math;
const SavedMap = GLOBAL.Map, SavedSet = GLOBAL.Set, SavedMapProto = SavedMap.prototype;
const { get: mapGet, set: mapSet, has: mapHas, delete: mapDelete } = SavedMapProto;
const { has: setHas, add: setAdd } = SavedSet.prototype, exec = GLOBAL.RegExp.prototype.exec;
const { normalize, toLowerCase, trim, codePointAt, slice } = GLOBAL.String.prototype;
const KEYS = { __proto__: null }, MARK = /^\p{M}$/u, WORD = /[\p{L}\p{N}]/u;
const ASCII = { __proto__: null, æ: 'ae', œ: 'oe', ß: 'ss', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' };

/** @typedef {[string, import('../model/types.js').Area]} Placed */
/** @typedef {{ field: (value: unknown, key: string | number, any?: boolean) => any,
 *   list: (value: unknown) => any[] | null, values: (value: unknown) => any[],
 *   copy: (target: object, value: unknown) => any }} Read */

/** Saved built-ins outline.js calls, each only through `call`. */
export const saved = { __proto__: null, mapGet, mapSet, mapHas, mapDelete, setHas, setAdd, trim, slice, min, max };
/** @param {Function} fn @param {unknown} self @param {unknown[]} args @returns {any} */
export const call = (fn, self, args) => apply(fn, self, args);
/** @returns {Map<any, any>} */ export const newMap = () => construct(SavedMap, []);
/** @returns {Set<any>} */ export const newSet = () => construct(SavedSet, []);
/** A finite number, saved. @param {unknown} v @returns {v is number} */
export const isFiniteNumber = (v) => apply(finite, undefined, [v]);
/** A heading level from 1 to 6 for a finite number, else 2. @param {unknown} raw */
export const levelOf = (raw) => typeof raw === 'number' && isFiniteNumber(raw)
  ? apply(min, undefined, [6, apply(max, undefined, [1, apply(round, undefined, [raw])])]) : 2;
/** Whether `text` has a letter or a digit. @param {string} text */
export const hasWord = (text) => apply(exec, WORD, [text]) !== null;

/** An object; never document.all, which typeof calls undefined though it is not.
 * @param {unknown} v @returns {v is object} */
export function isObject(v) {
  if (typeof v === 'undefined' && v !== undefined) return false;
  return typeof v === 'object' && v !== null;
}
/** An object that is no list; a revoked proxy is neither. @param {unknown} v @returns {v is object} */
export function isRecord(v) {
  try {
    return isObject(v) && !apply(isArray, undefined, [v]);
  } catch {
    return false;
  }
}

/** Puts data at `key`; no setter runs. @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  apply(defineProperty, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}
/** @param {any[]} list @param {unknown} value */
export const push = (list, value) => put(list, list.length, value);

/** A reader for one call: each (object, key) is described once and each key list asked once.
 * @returns {Read} */
export function reader() {
  const seen = newMap();
  /** @param {object} value @returns {Map<any, any>} */
  const facts = (value) => {
    let m = apply(mapGet, seen, [value]);
    if (m === undefined) apply(mapSet, seen, [value, (m = newMap())]);
    return m;
  };
  /** @param {object} value @param {string | symbol} key */
  const entry = (value, key) => {
    const m = facts(value);
    let e = apply(mapGet, m, [key]);
    if (e !== undefined) return e;
    e = { __proto__: null, data: false, enumerable: false, value: undefined };
    try {
      const d = apply(describe, undefined, [value, key]);
      if (d !== undefined && apply(hasOwn, undefined, [d, 'value'])) {
        e.data = true;
        e.enumerable = d.enumerable === true;
        e.value = d.value;
      }
    } catch { /* a throwing or revoked trap: absent */ }
    apply(mapSet, m, [key, e]);
    return e;
  };
  /** @param {object} value @returns {(string | symbol)[] | null} */
  const keys = (value) => {
    const m = facts(value);
    if (!apply(mapHas, m, [KEYS])) {
      let list = null;
      try {
        list = apply(ownKeys, undefined, [value]);
      } catch { /* absent */ }
      apply(mapSet, m, [KEYS, list]);
    }
    return apply(mapGet, m, [KEYS]);
  };
  /** Own data at `key`; enumerable unless `any`. @param {unknown} value @param {string | number} key */
  const field = (value, key, any = false) => {
    if (!isObject(value)) return undefined;
    const e = entry(value, typeof key === 'number' ? `${key}` : key);
    return e.data && (any || e.enumerable) ? e.value : undefined;
  };
  /** A dense array's items, else null: own data `length` up to 2^32 - 1, and its own keys exactly `length` and each
   * index below it, written the one way String writes it ('01', '-0' and '0.5' are none). @param {unknown} value */
  const list = (value) => {
    if (!isObject(value)) return null;
    try {
      if (!apply(isArray, undefined, [value])) return null;
    } catch {
      return null;
    }
    const e = entry(value, 'length'), length = e.data ? e.value : -1, all = keys(value);
    if (!apply(integer, undefined, [length]) || length < 0 || length > 0xffffffff) return null;
    if (all === null || all.length !== length + 1) return null;
    for (let i = 0; i < all.length; i++) {
      const key = all[i], n = typeof key === 'string' ? +key : NaN;
      if (key !== 'length' && (!apply(integer, undefined, [n]) || n < 0 || n >= length || `${n}` !== key)) return null;
    }
    const items = [];
    for (let i = 0; i < length; i++) {
      const item = entry(value, `${i}`);
      if (!item.data || !item.enumerable) return null;
      put(items, i, item.value);
    }
    return items;
  };
  /** Own enumerable data at `value`'s own keys, string keys only unless `symbols`.
   * @param {unknown} value @param {(key: string | symbol, item: unknown) => void} each @param {boolean} symbols */
  const own = (value, each, symbols) => {
    const all = isObject(value) ? keys(value) : null;
    for (let i = 0; all !== null && i < all.length; i++) {
      const key = all[i], e = typeof key === 'string' || symbols ? entry(/** @type {object} */ (value), key) : null;
      if (e !== null && e.data && e.enumerable) each(key, e.value);
    }
  };
  return {
    field,
    list,
    values(value) {
      /** @type {any[]} */ const out = [];
      own(value, (_, item) => push(out, item), false);
      return out;
    },
    copy(target, value) {
      own(value, (key, item) => put(target, key, item), true);
      return target;
    },
  };
}

/** A grid area as four whole lines from 1, starts before ends; else null. @param {Read} read @param {unknown} value
 * @returns {import('../model/types.js').Area | null} */
export function gridArea(read, value) {
  const a = read.list(value);
  if (a === null || a.length !== 4) return null;
  for (let i = 0; i < 4; i++) if (!apply(integer, undefined, [a[i]]) || a[i] < 1) return null;
  return a[0] < a[2] && a[1] < a[3] ? /** @type {any} */ (a) : null;
}

/** Stable insertion sort in place. @template T @param {T[]} list @param {(a: T, b: T) => boolean} before */
function sortBy(list, before) {
  for (let i = 1; i < list.length; i++) {
    const item = list[i];
    let j = i - 1;
    for (; j >= 0 && before(item, list[j]); j--) list[j + 1] = list[j];
    list[j + 1] = item;
  }
}

/** derive.js readingOrder's rule: overlapping row bands top to bottom, each left to right, ties in block order; no
 * Array member runs. @param {Placed[]} placed @returns {Placed[]} */
export function bandOrder(placed) {
  /** @type {{ p: Placed, k: number }[]} */ const rows = [];
  /** @type {Placed[]} */ const out = [];
  for (let k = 0; k < placed.length; k++) push(rows, { p: placed[k], k });
  sortBy(rows, (a, b) => a.p[1][0] < b.p[1][0]);
  /** @type {{ p: Placed, k: number }[]} */ let band = [];
  const flush = () => {
    sortBy(band, (a, b) => a.p[1][1] < b.p[1][1] || (a.p[1][1] === b.p[1][1] && a.k < b.k));
    for (let i = 0; i < band.length; i++) push(out, band[i].p);
    band = [];
  };
  let end = -Infinity;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].p[1][0] >= end && band.length > 0) flush();
    push(band, rows[i]);
    end = apply(max, undefined, [end, rows[i].p[1][2]]);
  }
  flush();
  return out;
}

/** The anchor slug's base: folded to ASCII letters and digits, runs of anything else one hyphen, no String or RegExp
 * member a page could replace. @param {string} text */
export function slugBase(text) {
  const folded = apply(toLowerCase, apply(normalize, text, ['NFKD']), []);
  let slug = '', gap = false;
  for (let i = 0; i < folded.length;) {
    const point = apply(codePointAt, folded, [i]), size = point > 0xffff ? 2 : 1;
    const ch = apply(slice, folded, [i, i + size]);
    i += size;
    if (apply(exec, MARK, [ch]) !== null) continue;
    const ascii = ASCII[ch], alnum = (point >= 0x61 && point <= 0x7a) || (point >= 0x30 && point <= 0x39);
    const piece = ascii !== undefined ? ascii : alnum ? ch : '';
    if (piece === '') {
      gap = true;
      continue;
    }
    if (gap && slug !== '') slug += '-';
    slug += piece;
    gap = false;
  }
  return slug || 'heading';
}
