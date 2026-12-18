// What roving.js reads from the canvas and its blocks, with every built-in taken at load. A member is found by its
// descriptor on the node or the first prototype that has it, read once; Object.prototype, Array.prototype and
// Function.prototype never supply one, so a planted `matches` or `getAttribute` makes no block. A platform accessor
// (childNodes, ownerDocument) runs once, as the DOM needs it to. A list is its length and each index, described once,
// as own data; a hole or an index that is no data makes no list. Nothing here catches: roving.js does, and gives a
// safe answer without touching what was thrown.

const apply = Reflect.apply, construct = Reflect.construct, define = Reflect.defineProperty;
const describe = Reflect.getOwnPropertyDescriptor, protoOf = Reflect.getPrototypeOf, hasOwn = Object.hasOwn;
const isInteger = Number.isInteger, SavedArray = Array, SavedNumber = Number;
const charAt = String.prototype.charCodeAt, slice = String.prototype.slice;
const STOPS = [Object.prototype, Array.prototype, Function.prototype];
const COMMA = 44;

/** @param {unknown} value @returns {value is object} */
export const isObject = (value) => (typeof value === 'object' && value !== null) || typeof value === 'function';

/** Defines `value` at `key` as plain data, so no prototype setter runs. @param {object} target
 * @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** A fresh array of `length` holes, to fill with put. @param {number} length @returns {unknown[]} */
export const sized = (length) => construct(SavedArray, [length]);

/** Where `key` is found from `target` up: the holder's descriptor, or undefined at a stop or the chain's end.
 * @param {object} target @param {string} key */
function found(target, key) {
  /** @type {unknown} */ let at = target;
  for (let depth = 0; depth < 64 && isObject(at); depth++) {
    if (at === STOPS[0] || at === STOPS[1] || at === STOPS[2]) return;
    const entry = apply(describe, undefined, [at, key]);
    if (entry !== undefined) return entry;
    at = apply(protoOf, undefined, [at]);
  }
}

/** `target`'s `key`, read once: a data value as stored, an accessor's getter run once, else undefined.
 * @param {unknown} target @param {string} key @returns {unknown} */
export function member(target, key) {
  if (!isObject(target)) return;
  const entry = found(target, key);
  if (entry === undefined) return;
  if (apply(hasOwn, undefined, [entry, 'value'])) return entry.value;
  const get = apply(hasOwn, undefined, [entry, 'get']) ? entry.get : undefined;
  return typeof get === 'function' ? apply(get, target, []) : undefined;
}

/** `target`'s `key` and how to set it, from one lookup: its value as member reads it, and the found accessor's
 * setter, else defining own data. @param {unknown} target @param {string} key
 * @returns {{ value: unknown, fn: unknown, data: boolean }} */
export function field(target, key) {
  const entry = isObject(target) ? found(target, key) : undefined;
  const has = (/** @type {string} */ name) => entry !== undefined && apply(hasOwn, undefined, [entry, name]);
  const get = has('get') ? entry?.get : undefined, set = has('set') ? entry?.set : undefined;
  const value = has('value') ? entry?.value : typeof get === 'function' ? apply(get, target, []) : undefined;
  const how = { __proto__: null, value, fn: set, data: typeof set !== 'function' };
  return /** @type {{ value: unknown, fn: unknown, data: boolean }} */ (/** @type {unknown} */ (how));
}

/** @typedef {{ ops: { fn: unknown, target: unknown, args: unknown[] }[], n: number }} Plan */

/** A plan of writes, to run only once every read is done. @returns {Plan} */
export const plan = () => /** @type {Plan} */ (/** @type {unknown} */ ({ __proto__: null, ops: sized(0), n: 0 }));

/** Adds a call of `fn` on `target` with `args` to `writes`; one that is no function is skipped when run.
 * @param {Plan} writes @param {unknown} fn @param {unknown} target @param {unknown[]} args */
export function later(writes, fn, target, args) {
  put(writes.ops, writes.n++, { __proto__: null, fn, target, args });
}

/** Runs the planned writes in order. A write that throws stops the rest; the ones before it stay.
 * @param {Plan} writes */
export function runPlan(writes) {
  for (let i = 0; i < writes.n; i++) {
    const op = writes.ops[i];
    if (typeof op.fn === 'function') apply(op.fn, op.target, op.args);
  }
}

/** Calls `target`'s method `key` once with `args`; undefined when it has none.
 * @param {unknown} target @param {string} key @param {unknown[]} args */
export function invoke(target, key, args) {
  const fn = member(target, key);
  return typeof fn === 'function' ? apply(fn, target, args) : undefined;
}

/** A dense copy of a list's items, its length read once and each index described once as own data; null when it
 * is no list. @param {unknown} list @returns {unknown[] | null} */
export function items(list) {
  if (!isObject(list)) return null;
  const length = member(list, 'length');
  if (!apply(isInteger, undefined, [length]) || /** @type {number} */ (length) < 0
    || /** @type {number} */ (length) > 0xffff) return null;
  const n = /** @type {number} */ (length), out = sized(n);
  for (let i = 0; i < n; i++) {
    const entry = apply(describe, undefined, [list, `${i}`]);
    if (entry === undefined || !apply(hasOwn, undefined, [entry, 'value'])) return null;
    put(out, i, entry.value);
  }
  return out;
}

/** A block's data-area as [rowStart, colStart, rowEnd, colEnd]: each comma-separated part as Number reads it, NaN
 * where there is none. @param {unknown} value @returns {number[]} */
export function areaOf(value) {
  const text = typeof value === 'string' ? value : '', area = sized(4);
  let from = 0, at = 0;
  for (let i = 0; i <= text.length && at < 4; i++) {
    if (i < text.length && apply(charAt, text, [i]) !== COMMA) continue;
    put(area, at++, SavedNumber(apply(slice, text, [from, i])));
    from = i + 1;
  }
  while (at < 4) put(area, at++, NaN);
  return /** @type {number[]} */ (area);
}

/** A number as Number reads a stored attribute; NaN when there is none. @param {unknown} value */
export const numberOf = (value) => typeof value === 'string' ? SavedNumber(value) : NaN;
