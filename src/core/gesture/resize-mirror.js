// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/resize-mirror.js
// Alt held during a handle pull on one block resizes it evenly about its centre (ours, not read on the oracle):
// what the pulled edge moved from the press, the opposite edge moves the other way. A corner does it on both axes.
// The mirrored edge stops at the grid's sides and at row 1; a shrink stops where the block would go under its floor.
// A group's box does the same (group-ratio.js in Fluid Editor, not ported). Read on every move, so pressing or
// letting go of Alt mid-pull switches at the next one.
// Events and areas are read as own data, each (object, key) once per call even when the press and the snap are one
// list: no getter, iterator, valueOf or prototype supplies a value, a value that is no number is NaN before any
// arithmetic runs, and a throwing proxy reads as none. Built-ins are taken at load, so replacing them later changes
// nothing.
const { getOwnPropertyDescriptor: describe, hasOwn } = Object, isArray = Array.isArray, apply = Reflect.apply;
const { max, min, floor } = Math, includes = String.prototype.includes;
const SavedMap = Map, { get: mapGet, set: mapSet, has: mapHas } = Map.prototype;

/** @typedef {[number, number, number, number]} Area [r0, c0, r1, c1], exclusive ends */
/** @typedef {(value: unknown, key: string | number, enumerable?: boolean) => any} Read */

/** @param {unknown} v @returns {v is number} */
const num = (v) => typeof v === 'number';

/** Own data at `key`, else undefined; a throwing proxy has none. @param {unknown} value @param {string} key */
function own(value, key, enumerable = true) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
  try {
    const entry = describe(value, key);
    return entry !== undefined && hasOwn(entry, 'value') && (!enumerable || entry.enumerable === true)
      ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** A reader for one call: each (object, key) is described once; 0 and '0' are one key. @returns {Read} */
function reader() {
  const seen = new SavedMap();
  return (value, key, enumerable = true) => {
    const k = typeof key === 'number' ? '' + key : key;
    let keys = apply(mapGet, seen, [value]);
    if (keys === undefined) apply(mapSet, seen, [value, (keys = new SavedMap())]);
    if (!apply(mapHas, keys, [k])) apply(mapSet, keys, [k, own(value, k, enumerable)]);
    return apply(mapGet, keys, [k]);
  };
}

/** An area's four lines: each an own number below the list's own length, else NaN.
 * @param {unknown} list @param {Read} read @returns {number[]} */
function linesOf(list, read) {
  let length = 0;
  try {
    length = isArray(list) ? read(list, 'length', false) : 0;
  } catch {
    length = 0;
  }
  const lines = [NaN, NaN, NaN, NaN];
  for (let i = 0; i < 4 && num(length) && i < length; i++) {
    const v = read(list, i);
    if (num(v)) lines[i] = v;
  }
  return lines;
}

// A lone block's pull with Alt held now: altKey must be the event's own true.
/** @type {(e: { altKey?: boolean }, group: unknown) => boolean} */
export const mirrorsPull = (e, group) => own(e, 'altKey') === true && !group;

// One axis: o0, o1 the span at the press, d how far the pulled edge went out (in is negative). Both edges move by d,
// a shrink by no more than keeps `least`, and each stops at lo and hi. Whole lines unless `whole` is false (pixels).
// Any input that is no number gives [NaN, NaN].
/**
 * @param {number} o0 @param {number} o1 @param {number} d @param {number} least @param {number} lo @param {number} hi
 * @returns {[number, number]}
 */
export function mirrorSpan(o0, o1, d, least, lo, hi, whole = true) {
  if (!num(o0) || !num(o1) || !num(d) || !num(least) || !num(lo) || !num(hi)) return [NaN, NaN];
  const half = (o1 - o0 - least) / 2;
  const k = max(d, -max(0, whole ? floor(half) : half));
  return [max(lo, o0 - k), min(hi, o1 + k)];
}

// The area [r0, c0, r1, c1] after the snap, mirrored from the area at the press for the handle `dir`. A dir that is
// no string mirrors nothing.
/**
 * @param {string} dir @param {Area} orig @param {Area} area @param {number} leastCols @param {number} lastLine
 * @returns {Area}
 */
export function mirrorArea(dir, orig, area, leastCols, lastLine) {
  const read = reader(), o = linesOf(orig, read), a = linesOf(area, read);
  const d = typeof dir === 'string' ? dir : '', has = (/** @type {string} */ s) => apply(includes, d, [s]);
  const least = num(leastCols) ? leastCols : NaN, last = num(lastLine) ? lastLine : NaN;
  let r0 = a[0], c0 = a[1], r1 = a[2], c1 = a[3], s = null;
  if (has('e')) s = mirrorSpan(o[1], o[3], c1 - o[3], least, 1, last);
  else if (has('w')) s = mirrorSpan(o[1], o[3], o[1] - c0, least, 1, last);
  if (s !== null) { c0 = s[0]; c1 = s[1]; }
  s = null;
  if (has('s')) s = mirrorSpan(o[0], o[2], r1 - o[2], 1, 1, Infinity);
  else if (has('n')) s = mirrorSpan(o[0], o[2], o[0] - r0, 1, 1, Infinity);
  if (s !== null) { r0 = s[0]; r1 = s[1]; }
  return [r0, c0, r1, c1];
}
