// A copy of a doc's live value, read through the call's own reader: each object once per call, as own data, every
// visit charged and its depth checked first. What cannot be read, a callable, a symbol or a cycle is left out; a
// list that is not dense cannot be read. The copy is plain data, defined, never assigned, so no prototype setter runs.
// It is handed back to the caller as a block's content, so it keeps Object.prototype and Array.prototype, as before.
import { put } from './binding-read.js';

const apply = Reflect.apply, construct = Reflect.construct, SavedWeakMap = WeakMap;
const weakHas = SavedWeakMap.prototype.has, weakSet = SavedWeakMap.prototype.set;
const weakDelete = SavedWeakMap.prototype.delete;

/** @typedef {ReturnType<typeof import('./binding-read.js').reader>} Reader */

/** @param {Reader} read @param {unknown} value @param {number} depth @param {WeakMap<object, true>} onPath
 * @returns {unknown} */
function copy(read, value, depth, onPath) {
  const found = read.object(value, depth);
  if (found === null) return typeof value === 'function' || typeof value === 'symbol' ? undefined : value;
  if (typeof found === 'symbol' || apply(weakHas, onPath, [value])) return;
  const object = /** @type {object} */ (value);
  apply(weakSet, onPath, [object, true]);
  const list = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ ([]));
  /** @type {Record<string, unknown>} */ const out = found.list ? list : {};
  const { keys, values } = found.data;
  for (let i = 0; i < keys.length; i++) {
    const kept = copy(read, values[keys[i]], depth + 1, onPath);
    if (kept !== undefined) put(out, keys[i], kept);
  }
  apply(weakDelete, onPath, [object]);
  return out;
}

/** The live value at `depth`, copied as own data; each comparison of the path is this copy's own.
 * @param {Reader} read @param {unknown} live @param {number} depth */
export function copyLive(read, live, depth) {
  return copy(read, live, depth, construct(SavedWeakMap, []));
}
