// The Terminal flow's readers of caller data. Each reads own enumerable data once per key: a getter, a trap or a
// revoked proxy is a fresh TypeError of ours, and no prototype supplies a value. Built-ins are taken at load and
// called through the saved Reflect.apply, and keys are defined, so a replaced built-in or a planted setter changes
// nothing.
const GLOBAL = globalThis;
const { apply, construct, ownKeys, defineProperty: define } = GLOBAL.Reflect;
const { getOwnPropertyDescriptor: describe, hasOwn } = GLOBAL.Object, isArray = GLOBAL.Array.isArray;
const isSafe = GLOBAL.Number.isSafeInteger, TypeErr = GLOBAL.TypeError;

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Finding & { blockId: string }} FlowFinding */
/** @typedef {{ blockId: string, level: number, title: string }} Heading */
/** @typedef {{ next: string | null, previous: string | null }} FocusLinks */
/** @typedef {{ blockId: string, type: string, area: Area, editable: boolean, interactive: boolean,
 *   bindingPath: string | null }} FlowTarget */
/** @typedef {{ viewport: { cols: number, rows: number }, contentRows: number, frame: string, readOnly: boolean,
 *   readingOrder: string[], headings: Heading[], focusOrder: string[], findings: FlowFinding[],
 *   targets: Record<string, FlowTarget>, focusLinks: Record<string, FocusLinks> }} FlowPlan */
/** @typedef {{ blockId: string | null, bindingPath: string | null, scrollTop: number }} FocusMove */

/** Calls a built-in taken at load. @param {Function} fn @param {unknown[]} args @param {unknown} [self] */
export const call = (fn, args, self) => apply(fn, self, args);

/** @param {string} what @returns {never} */
export function refuse(what) {
  throw construct(TypeErr, [`terminal ${what} must be own data`]);
}

/** An object, and not document.all (typeof says undefined, yet it is not). @param {unknown} value */
export const isObject = (value) => !(typeof value === 'undefined' && value !== undefined) && value !== null
  && typeof value === 'object';

/** Defines `value` at `key`: no setter, index setter or __proto__ sees it.
 * @param {object} target @param {string | number} key @param {unknown} value */
export const put = (target, key, value) =>
  call(define, [target, key, { __proto__: null, value, writable: true, enumerable: true, configurable: true }]);

/** @param {unknown[]} target @param {unknown} value */
export const push = (target, value) => put(target, target.length, value);

/** A number, else refused, so no valueOf runs. @param {unknown} value @param {string} what @returns {number} */
export const num = (value, what) => (typeof value === 'number' ? value : refuse(what));

/** The own data of an object that is no list, in a record with no prototype; undefined is empty when `optional`.
 * Anything else, an enumerable getter or a trap is refused. Symbol keys are left out.
 * @param {unknown} value @param {string} what @param {boolean} [optional] @returns {Record<string, any>} */
export function record(value, what, optional = false) {
  /** @type {Record<string, any>} */ const out = { __proto__: null };
  if (optional && value === undefined) return out;
  try {
    if (!isObject(value) || call(isArray, [value])) refuse(what);
    const keys = call(ownKeys, [value]);
    for (let i = 0; i < keys.length; i++) {
      const entry = call(describe, [value, keys[i]]);
      if (entry === undefined || entry.enumerable !== true || typeof keys[i] !== 'string') continue;
      if (!call(hasOwn, [entry, 'value'])) refuse(what);
      put(out, keys[i], entry.value);
    }
  } catch {
    refuse(what);
  }
  return out;
}

/** `record` of an object that is no list; any other value has none, and only a trap is refused.
 * @param {unknown} value @param {string} what */
export function recordOrNone(value, what) {
  try {
    return isObject(value) && !call(isArray, [value]) ? record(value, what) : record(undefined, what, true);
  } catch {
    return refuse(what);
  }
}

/** A fresh copy of a list whose own keys are exactly `length` (a safe integer to 2^32 - 1) and every index below it,
 * each own enumerable data: no hole, accessor, extra key or prototype item. Anything else is refused.
 * @param {unknown} value @param {string} what @returns {any[]} */
export function list(value, what) {
  /** @type {any[]} */ const items = [];
  try {
    if (!isObject(value) || !call(isArray, [value])) refuse(what);
    const size = call(describe, [value, 'length']), keys = call(ownKeys, [value]);
    const length = size !== undefined && call(hasOwn, [size, 'value']) ? size.value : -1;
    if (!call(isSafe, [length]) || length < 0 || length > 0xffffffff || keys.length !== length + 1) refuse(what);
    for (let i = 0; i < length; i++) {
      const entry = call(describe, [value, `${i}`]);
      if (entry === undefined || entry.enumerable !== true || !call(hasOwn, [entry, 'value'])) refuse(what);
      push(items, entry.value);
    }
  } catch {
    refuse(what);
  }
  return items;
}
