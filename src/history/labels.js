// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/step-labels.js
// Adapted: the label rule only. Each label sits on its entry (no stack kept beside the entries by place), and names
// are data: the Undo and Redo titles and the history list are strings; drawing them is chrome's job (no HTML here).
// A stack and its steps are read as own data: Object.prototype, Array.prototype, a hole, a getter, a key that is not
// enumerable or a proxy trap never names a step, a spoofed length is never walked, and a label is only ever a string.
// Each call reads each (object, key) once, so a step shared by several entries is read once. The built-ins it leans
// on are taken at load, so a page that replaces Object.hasOwn, a descriptor reader, Number.isSafeInteger, a Map method
// or an Array.prototype setter later cannot steer or intercept a name.
const getOwn = Object.getOwnPropertyDescriptor;
const hasOwn = Object.hasOwn;
const define = Object.defineProperty;
const isArray = Array.isArray;
const isSafeInteger = Number.isSafeInteger;
const ownKeys = Reflect.ownKeys;
const apply = Reflect.apply;
const SafeMap = Map;
const mapGet = Map.prototype.get;
const mapSet = Map.prototype.set;
const mapHas = Map.prototype.has;

// No own property at a key, or a trap that throws reading it: a hole.
const HOLE = Symbol('hole');
// The longest stack read: far past UNDO_LIMIT, and short enough that one pass over its keys stays cheap.
const MAX_LENGTH = 65535;

// The undo history keeps the newest UNDO_LIMIT steps; the oldest drop with their labels and selections.
export const UNDO_LIMIT = 500;
// How many steps a history list names by default, nearest first.
export const HISTORY_ROWS = 15;

/** @typedef {{ label: string }} Named */
/** @typedef {(target: unknown, key: string, any?: boolean) => unknown} Read */

/** Defines `value` at `index` as plain data: the descriptor has no prototype, so no inherited `get` or `set`, and no
 * Array.prototype setter, can intercept it. @param {unknown[]} list @param {number} index @param {unknown} value */
function put(list, index, value) {
  define(list, index, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, enumerable: true, writable: true,
    configurable: true }));
}

/** Array.isArray, but a revoked proxy is no list. @param {unknown} value */
function isList(value) {
  try {
    return isArray(value);
  } catch {
    return false;
  }
}

/** A reader for one call: the own data value at each (object, key), read once and kept. HOLE when there is no own
 * property or a trap throws; undefined for an accessor (no getter runs, and Object.prototype.value never answers for
 * it) or, unless `any`, a key that is not enumerable. @returns {Read} */
function reader() {
  const seen = new SafeMap();
  return (target, key, any = false) => {
    let keys = apply(mapGet, seen, [target]);
    if (keys === undefined) {
      keys = new SafeMap();
      apply(mapSet, seen, [target, keys]);
    }
    if (apply(mapHas, keys, [key])) return apply(mapGet, keys, [key]);
    /** @type {unknown} */ let value = HOLE;
    try {
      const entry = getOwn(/** @type {object} */ (target), key);
      if (entry !== undefined) {
        value = (any || entry.enumerable === true) && hasOwn(entry, 'value') ? entry.value : undefined;
      }
    } catch {
      value = HOLE;
    }
    apply(mapSet, keys, [key, value]);
    return value;
  };
}

/** A list's own `length` when it is an integer from 0 to MAX_LENGTH, else -1: no list, an accessor or a trap gives
 * -1. @param {unknown} list @param {Read} read */
function lengthOf(list, read) {
  if (!isList(list)) return -1;
  const length = read(list, 'length', true);
  return isSafeInteger(length) && /** @type {number} */ (length) >= 0 && /** @type {number} */ (length) <= MAX_LENGTH
    ? /** @type {number} */ (length) : -1;
}

/** A step's own label, '' for none, one that is no string, or a step that is no record. @param {unknown} step
 * @param {Read} read */
function labelIn(step, read) {
  if (step === null || typeof step !== 'object' || isList(step)) return '';
  const label = read(step, 'label');
  return typeof label === 'string' ? label : '';
}

/** The label of the step on top of `stack`, '' when the stack is empty or the step has none. One own read, at the
 * index below the own length: a hole or a getter there is no step. */
export function labelOf(/** @type {Named[]} */ stack) {
  const read = reader(), length = lengthOf(stack, read);
  return length > 0 ? labelIn(read(stack, '' + (length - 1)), read) : '';
}

/** Whether `stack` has exactly as many own index keys below its own length as that length: one pass over its keys,
 * counting, no sort and no descriptor read. @param {unknown} stack @param {number} length */
function dense(stack, length) {
  try {
    const keys = ownKeys(/** @type {object} */ (stack));
    let count = 0;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') continue;
      const index = +key;
      if (isSafeInteger(index) && index >= 0 && index < length && '' + index === key) count++;
    }
    return count === length;
  } catch {
    return false;
  }
}

/** The title of the Undo or Redo button: "Undo Moved a block", or plain "Undo" when the step has no label. */
export function titleOf(/** @type {'undo' | 'redo'} */ side, /** @type {string} */ label) {
  const verb = side === 'redo' ? 'Redo' : 'Undo';
  return typeof label === 'string' && label ? `${verb} ${label}` : verb;
}

/** The labels of up to `n` steps a button would take, nearest first; a step with no label reads 'Edit'. Only a dense
 * stack names steps, read by index from the top, so a hole or a spoofed length is never walked; a getter is no step.
 * `n` counts only as a nonnegative safe integer or Infinity: anything else names none, never coerced. O(n). */
export function stepNames(/** @type {Named[]} */ stack, n = HISTORY_ROWS) {
  const count = isSafeInteger(n) && n >= 0 ? n : n === Infinity ? Infinity : 0;
  const read = reader(), length = lengthOf(stack, read);
  /** @type {string[]} */ const names = [];
  if (length < 1 || count < 1 || !dense(stack, length)) return names;
  const last = count < length ? length - count : 0;
  let at = 0;
  for (let index = length - 1; index >= last; index--) {
    const step = read(stack, '' + index);
    if (step !== undefined && step !== HOLE) put(names, at++, labelIn(step, read) || 'Edit');
  }
  return names;
}
