// The STRESS-1 frame check and the RTL area mirror, for stress.js. Frames, boxes and areas are read as own data, each
// (object, key) once per call even when objects are shared: no getter, iterator or prototype supplies a value, a value
// of the wrong type is no value before any arithmetic runs, and a throwing proxy reads as none. Built-ins are taken at
// load, so a page that replaces them later changes nothing.
const { getOwnPropertyDescriptor: describe, defineProperty: define, hasOwn } = Object;
const { isFinite, isSafeInteger } = Number, { min: least, max: most } = Math, isArray = Array.isArray;
const apply = Reflect.apply, SavedMap = Map, { get: mapGet, set: mapSet, has: mapHas } = Map.prototype;

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {{ code: string, blocks?: string[] }} Finding */
/** @typedef {(value: unknown, key: PropertyKey, enumerable?: boolean) => any} Read */

export const WIDTH = 320;
export const EPSILON = 1e-7; // Arithmetic rounding at fractional track boundaries.
const FIELDS = ['id', 'x', 'y', 'w', 'h', 'content_w', 'content_h', 'pinned'];

/** Puts data at `key`; no setter runs. @param {object} target @param {PropertyKey} key @param {unknown} value */
export const put = (target, key, value) => define(target, key,
  /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true, enumerable: true, configurable: true }));

/** Own data at `key`, else undefined. @param {unknown} value @param {PropertyKey} key @returns {any} */
function own(value, key, enumerable = true) {
  try {
    const entry = describe(value, key);
    return entry !== undefined && hasOwn(entry, 'value') && (!enumerable || entry.enumerable === true)
      ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** A reader for one call: each (object, key) is described once, so a shared object answers the same each time.
 * @returns {Read} */
function reader() {
  const seen = new SavedMap();
  return (value, key, enumerable = true) => {
    let keys = apply(mapGet, seen, [value]);
    if (keys === undefined) apply(mapSet, seen, [value, (keys = new SavedMap())]);
    if (!apply(mapHas, keys, [key])) apply(mapSet, keys, [key, own(value, key, enumerable)]);
    return apply(mapGet, keys, [key]);
  };
}

/** A list's own length from 0 to 2^32 - 1, else -1. @param {unknown} list @param {Read} read */
function lengthOf(list, read) {
  try {
    const length = isArray(list) ? read(list, 'length', false) : -1;
    return isSafeInteger(length) && length >= 0 && length <= 0xffffffff ? length : -1;
  } catch {
    return -1;
  }
}

/** Mirrors the two column lines around the centre of the frame, keeping rows and spans. A line that is no safe
 * integer, or cols that are not a safe whole count of at least one, give NaN where they would be used. */
export function mirrorArea(/** @type {Area} */ area, /** @type {number} */ cols) {
  const line = (/** @type {number} */ i) => { const v = own(area, i); return isSafeInteger(v) ? v : NaN; };
  const edge = isSafeInteger(cols) && cols >= 1 && isSafeInteger(cols + 2) ? cols + 2 : NaN;
  const flip = (/** @type {number} */ c) => (isSafeInteger(edge - c) ? edge - c : NaN);
  const r0 = line(0), c0 = line(1), r1 = line(2), c1 = line(3);
  return /** @type {Area} */ ([r0, flip(c1), r1, flip(c0)]);
}

/** A box's own fields, its area copied as four lines or null; null for no object.
 * @param {unknown} box @param {Read} read @returns {Record<string, any> | null} */
function readBox(box, read) {
  if (box === null || (typeof box !== 'object' && typeof box !== 'function')) return null;
  /** @type {Record<string, any>} */ const b = { __proto__: null };
  for (let i = 0; i < FIELDS.length; i++) b[FIELDS[i]] = read(box, FIELDS[i]);
  const area = read(box, 'area'), four = lengthOf(area, read) === 4;
  const lines = [];
  for (let i = 0; four && i < 4; i++) put(lines, i, read(area, i));
  b.area = four ? lines : null;
  return b;
}

/** Every value checked by type before any arithmetic. @param {Record<string, any> | null} b */
function complete(b) {
  if (b === null || typeof b.id !== 'string' || b.area === null) return false;
  const area = b.area, sizes = [b.x, b.y, b.w, b.h, b.content_w, b.content_h];
  for (let i = 0; i < 4; i++) if (!isSafeInteger(area[i])) return false;
  for (let i = 0; i < 6; i++) if (!isFinite(sizes[i])) return false;
  return area[0] >= 1 && area[0] < area[2] && area[1] < area[3] && least(b.w, b.h, b.content_w, b.content_h) >= 0;
}

/** @param {Record<string, any>} a @param {Record<string, any>} b */
const overlaps = (a, b) => least(a.x + a.w, b.x + b.w) - most(a.x, b.x) > EPSILON
  && least(a.y + a.h, b.y + b.h) - most(a.y, b.y) > EPSILON;

/** Checks a projected or supplied frame. A pair may overlap when both places were explicitly pinned; an incomplete
 * box has its own finding and is paired with none. @param {unknown} frame @returns {Finding[]} */
export function checkStressFrame(frame) {
  const read = reader();
  const cols = read(frame, 'cols'), viewport_w = read(frame, 'viewport_w'), scroll_w = read(frame, 'scroll_w');
  const list = read(frame, 'boxes'), length = lengthOf(list, read);
  if (!isSafeInteger(cols) || cols < 1 || !isSafeInteger(cols + 1) || viewport_w !== WIDTH || !isFinite(scroll_w)
    || scroll_w < 0 || length < 1) return [{ code: 'incomplete-frame' }];
  /** @type {Finding[]} */ const findings = [];
  const add = (/** @type {Finding} */ finding) => put(findings, findings.length, finding);
  if (scroll_w - viewport_w > EPSILON) add({ code: 'horizontal-scroll' });
  /** @type {any[]} */ const boxes = [];
  for (let i = 0; i < length; i++) put(boxes, i, readBox(read(list, i), read));
  for (let i = 0; i < length; i++) {
    const b = boxes[i];
    if (!complete(b)) {
      add({ code: 'incomplete-box', blocks: [b === null ? undefined : b.id] });
      continue;
    }
    const area = b.area;
    if (b.content_w - b.w > EPSILON || b.content_h - b.h > EPSILON) add({ code: 'clipped-box', blocks: [b.id] });
    if (area[1] < 1 || area[3] > cols + 1 || b.x < -EPSILON || b.x + b.w - viewport_w > EPSILON) {
      add({ code: 'horizontal-overflow', blocks: [b.id] });
    }
    for (let j = i + 1; j < length; j++) {
      const other = boxes[j];
      if (complete(other) && !(b.pinned === true && other.pinned === true) && overlaps(b, other)) {
        add({ code: 'unpinned-overlap', blocks: [b.id, other.id] });
      }
    }
  }
  return findings;
}
