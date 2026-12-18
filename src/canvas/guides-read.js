// What guides.js reads from a section and an area, as own data with every built-in taken at module load: the frame a
// guide snaps in and the places drawn there (as frames.js resolves them, read here so no live built-in decides it),
// and a Seam 1 area, its length and each line described once. No getter or prototype member runs or supplies a value.
import { compactSuggestion } from '../geometry/compact-policy.js';
import { COMPACT_COLS } from '../model/place.js';
import { isList, ownRecord } from '../model/own-data.js';

/** @typedef {import('../model/types.js').Area} Area */

const apply = Reflect.apply, define = Reflect.defineProperty, describe = Reflect.getOwnPropertyDescriptor;
const hasOwn = Object.hasOwn, keysOf = Object.keys, isInteger = Number.isInteger;

/** Defines `value` at `key` as plain data, so no prototype setter runs. @param {object} target
 * @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** The own data value of `list` at `key`, described once, enumerable unless it is the length; `missing` when there
 * is none. @param {object} list @param {string} key @param {unknown} missing */
function line(list, key, missing) {
  const entry = apply(describe, undefined, [list, key]);
  return entry !== undefined && (key === 'length' || entry.enumerable === true)
    && apply(hasOwn, undefined, [entry, 'value'])
    ? entry.value : missing;
}

/** A fresh copy of a Seam 1 area, four own whole lines from 1 with each start before its end and the last column
 * line at most `last`, else null. The length and each line are described once. @param {unknown} value
 * @param {number} [last] @returns {Area | null} */
export function areaOf(value, last = Infinity) {
  if (!isList(value)) return null;
  const area = /** @type {Area} */ (/** @type {unknown} */ ([]));
  try {
    const list = /** @type {object} */ (value);
    if (line(list, 'length', -1) !== 4) return null;
    for (let i = 0; i < 4; i++) {
      const at = line(list, `${i}`, 0);
      if (!apply(isInteger, undefined, [at]) || at < 1) return null;
      put(area, i, at);
    }
  } catch {
    return null;
  }
  return area[0] < area[2] && area[1] < area[3] && area[3] <= last ? area : null;
}

/** The columns of frame `name` in a section copy and the places drawn there, as frames.js resolves them: the stored
 * frame, else the compact frame a wide reference implies; its own places when pinned, else the reference frame's
 * compact suggestion. @param {unknown} section @param {string} name
 * @returns {{ cols: unknown, placed: Record<string, unknown> }} */
export function framePlaces(section, name) {
  const frames = ownRecord(ownRecord(ownRecord(section).layout).frames);
  const implied = (/** @type {string} */ key) => key === 'compact' && frames.compact === undefined
    && frames.wide !== undefined && ownRecord(frames.wide).ref === true;
  const frameOf = (/** @type {string} */ key) =>
    frames[key] !== undefined ? frames[key] : implied(key) ? { cols: COMPACT_COLS } : undefined;
  const cols = ownRecord(frameOf(name)).cols;
  const keys = apply(keysOf, undefined, [frames]);
  let ref;
  for (let i = 0; i < keys.length && ref === undefined; i++) {
    if (ownRecord(frames[keys[i]]).ref === true) ref = keys[i];
  }
  const stored = frameOf(frames[name] !== undefined || implied(name) ? name : ref ?? keys[0] ?? name);
  if (stored === undefined) return { cols, placed: ownRecord(null) };
  const active = ownRecord(stored), places = active.places;
  if (places !== null && typeof places === 'object' && !isList(places)) return { cols, placed: ownRecord(places) };
  const derived = ref === undefined ? null : compactSuggestion(/** @type {never} */ (section),
    /** @type {never} */ (frames[ref]), /** @type {never} */ (active.cols));
  return { cols, placed: ownRecord(derived) };
}
