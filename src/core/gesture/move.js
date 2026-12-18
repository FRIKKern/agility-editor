// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// updateMove and endGesture's drop for one block, adapted: pure functions on a section, a frame and a snapshot, a
// pointer y read from the grid's top, and one `place` op on the drop instead of a model write. The margin-track tables,
// the centre snap, groups, drops on another section or a stack, and the ghost's clamp to the grid stay out.
// The section, options, pointer, state and snapshot are read as own enumerable data only: a getter, a hidden or
// inherited key, a hole or Array.prototype gives nothing, each (object, key) is read once per call, and a proxy trap
// that throws or a revoked proxy holds nothing and throws nothing. The snap rules get a copy of the snapshot's own
// data. No member a page could replace on a prototype or a global is leaned on: each is taken once, at load.

import { snapColumn, snapRow } from '../../geometry/snap.js';
import { dragAxis } from './drag-axis.js';

const SavedMap = Map;
const SavedError = Error;
const mapGet = Map.prototype.get;
const mapSet = Map.prototype.set;
const mapHas = Map.prototype.has;
const apply = Reflect.apply;
const ownKeys = Reflect.ownKeys;
const describe = Object.getOwnPropertyDescriptor;
const defineProperty = Object.defineProperty;
const hasOwn = Object.hasOwn;
const isArray = Array.isArray;
const isSafeInteger = Number.isSafeInteger;
const max = Math.max;

/** @typedef {import('../../geometry/snapshot.js').Snapshot} Snapshot */
/** @typedef {import('./drop.js').Area} Area */
/** @typedef {import('./drop.js').Box} Box */
/** @typedef {{ x: number, y: number, shift?: boolean }} Pointer x on the snapshot's scale, y from the grid's top */
/**
 * @typedef {{ sid: string, frame: string, id: string, m: Snapshot, orig: Area, target: Area, ghost: Box,
 *   x0: number, y0: number, grab: { x: number, y: number }, axis: 'rows' | 'cols' | null, derived?: object }} MoveState
 */
/** @typedef {{ value: unknown, enumerable: boolean } | null} Entry */
/** @typedef {Map<unknown, Map<PropertyKey, Entry>>} Reads */

/** An own data property, described once per call (0 and "0" one key); else null. @param {Reads} reads
 * @param {unknown} value @param {PropertyKey} key @returns {Entry} */
function entryOf(reads, value, key) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return null;
  const k = typeof key === 'number' ? '' + key : key;
  let seen = apply(mapGet, reads, [value]);
  if (seen === undefined) apply(mapSet, reads, [value, seen = new SavedMap()]);
  if (apply(mapHas, seen, [k])) return apply(mapGet, seen, [k]);
  /** @type {Entry} */ let found = null;
  try {
    const entry = describe(value, k);
    if (entry !== undefined && hasOwn(entry, 'value')) {
      found = /** @type {Entry} */ ({ __proto__: null, value: entry.value, enumerable: entry.enumerable === true });
    }
  } catch {
    found = null;
  }
  apply(mapSet, seen, [k, found]);
  return found;
}

/** An own enumerable data value. @param {Reads} reads @param {unknown} value @param {PropertyKey} key */
function own(reads, value, key) {
  const entry = entryOf(reads, value, key);
  return entry !== null && entry.enumerable ? entry.value : undefined;
}

/** An own number, or NaN. @param {Reads} reads @param {unknown} value @param {string} key */
function num(reads, value, key) {
  const v = own(reads, value, key);
  return typeof v === 'number' ? v : NaN;
}

/** Sets key past any setter. @param {object} on @param {PropertyKey} key @param {unknown} value */
function put(on, key, value) {
  defineProperty(on, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, enumerable: true,
    writable: true, configurable: true }));
}

/** A copy of an array of own enumerable data items, no holes, or null. @param {Reads} reads @param {unknown} list
 * @returns {unknown[] | null} */
function listOf(reads, list) {
  try {
    if (!isArray(list)) return null;
    const length = entryOf(reads, list, 'length')?.value;
    if (typeof length !== 'number' || !isSafeInteger(length) || length < 0) return null;
    const keys = ownKeys(/** @type {object} */ (list));
    let count = 0;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], n = typeof key === 'string' ? +key : -1;
      if (isSafeInteger(n) && n >= 0 && n < length && '' + n === key) count++;
    }
    if (count !== length) return null;
    /** @type {unknown[]} */ const out = [];
    for (let i = 0; i < length; i++) {
      const entry = entryOf(reads, list, i);
      if (entry === null || !entry.enumerable) return null;
      put(out, i, entry.value);
    }
    return out;
  } catch {
    return null;
  }
}

/** Item i of a copy if a number, else NaN. @param {unknown[]} list @param {number} i */
function at(list, i) {
  const v = isSafeInteger(i) && i >= 0 && i < list.length ? list[i] : undefined;
  return typeof v === 'number' ? v : NaN;
}

/** A copy of the snapshot for the snap rules. @param {Reads} reads @param {unknown} m @returns {Snapshot} */
function gridOf(reads, m) {
  const starts = own(reads, m, 'colStart'), ends = own(reads, m, 'colEnd');
  const colStart = listOf(reads, starts) ?? [];
  const colEnd = ends === starts ? colStart : listOf(reads, ends) ?? [];
  return /** @type {any} */ ({ __proto__: null, colStart, colEnd, cg: num(reads, m, 'cg'), rg: num(reads, m, 'rg'),
    pitch: num(reads, m, 'pitch') });
}

/** drop.js boxOf on a copy. @param {Snapshot} g @param {unknown[]} a @returns {Box} */
function boxOf(g, a) {
  const x = at(g.colStart, at(a, 1) - 1), pitch = g.pitch;
  return { x, y: (at(a, 0) - 1) * pitch, width: at(g.colEnd, at(a, 3) - 2) - x,
    height: (at(a, 2) - at(a, 0)) * pitch - g.rg };
}

/** @param {unknown} v @returns {PropertyKey[]} */
function keysOf(v) {
  try {
    return ownKeys(/** @type {object} */ (v));
  } catch {
    return [];
  }
}

const say = (/** @type {unknown} */ v) => (typeof v === 'string' ? v : 'that');

/** drop.js areaOf, with frameAt's implied compact frame. @param {Reads} reads @param {unknown} section
 * @param {unknown} frame @param {unknown} id @param {unknown} derived @returns {Area} */
function areaOf(reads, section, frame, id, derived) {
  const frames = own(reads, own(reads, section, 'layout'), 'frames');
  let f = typeof frame === 'string' ? own(reads, frames, frame) : undefined;
  if (f === undefined && frame === 'compact' && !entryOf(reads, frames, 'compact')?.enumerable
    && own(reads, own(reads, frames, 'wide'), 'ref') === true) f = { __proto__: null };
  if (!f) throw new SavedError(`${say(frame)} is not a frame of this section`);
  const places = own(reads, f, 'places');
  const place = typeof id === 'string' ? own(reads, places ?? derived, id) : undefined;
  const area = place ? listOf(reads, own(reads, place, 'area')) : null;
  const hint = places ? '' : ': pass its derived boxes';
  if (area === null) throw new SavedError(`${say(id)} has no place in ${say(frame)}${hint}`);
  return /** @type {Area} */ (area);
}

/**
 * The press on a block: where it is, and where the pointer holds it (the grab offset, kept for the whole drag).
 * @param {any} section @param {string} frame @param {string} id @param {Pointer} pointer @param {Snapshot} snapshot
 * @param {{ derived?: Record<string, { area: number[] }> }} [opts] a derived frame's boxes
 * @returns {MoveState}
 */
export function startMove(section, frame, id, pointer, snapshot, opts) {
  /** @type {Reads} */ const reads = new SavedMap();
  const derived = own(reads, opts, 'derived');
  const orig = areaOf(reads, section, frame, id, derived);
  const ghost = boxOf(gridOf(reads, snapshot), orig);
  const x0 = num(reads, pointer, 'x'), y0 = num(reads, pointer, 'y');
  const grab = { x: x0 - ghost.x, y: y0 - ghost.y };
  return { sid: /** @type {string} */ (own(reads, section, 'id')), frame, id, m: snapshot, orig, target: orig, ghost,
    x0, y0, grab, axis: null, ...(derived && { derived }) };
}

/**
 * A pointer move: the ghost follows the pointer by the grab offset, and the target is the area the snap rules give.
 * Shift keeps the axis the pointer moved most along (drag-axis.js). Returns the next state; the input is not changed.
 * @param {MoveState} state @param {Pointer} pointer @returns {MoveState}
 */
export function updateMove(state, pointer) {
  /** @type {Reads} */ const reads = new SavedMap();
  /** @type {any} */ const next = {}, keys = keysOf(state);
  for (let i = 0; i < keys.length; i++) {
    const entry = entryOf(reads, state, keys[i]);
    if (entry !== null && entry.enumerable) put(next, keys[i], entry.value);
  }
  const m = gridOf(reads, own(reads, state, 'm')), o = listOf(reads, own(reads, state, 'orig')) ?? [];
  const r0 = at(o, 0), c0 = at(o, 1), r1 = at(o, 2), c1 = at(o, 3), grab = own(reads, state, 'grab');
  const w = c1 - c0, h = r1 - r0, x = num(reads, pointer, 'x'), y = num(reads, pointer, 'y');
  const home = boxOf(m, o);
  const axis = dragAxis(x - num(reads, state, 'x0'), y - num(reads, state, 'y0'), !!own(reads, pointer, 'shift'));
  const left = axis === 'cols' ? home.x : x - num(reads, grab, 'x');
  const top = axis === 'rows' ? home.y : y - num(reads, grab, 'y');
  const last = m.colStart.length + 1;
  // A block that starts on the left margin track goes as far as the last column, not the right margin.
  const cMax = max(c0, (c0 === 1 ? last - 1 : last) - w);
  // The edge in front decides (FE:G4): the right one going right, the left one going left. A block on the left margin
  // track goes right by its left edge, as its width is about to change.
  const dx = left - home.x;
  let nc0 = dx > 0 && c0 > 1 ? snapColumn(m, c1, dx, 1 + w, cMax + w) - w : snapColumn(m, c0, dx, 1, cMax);
  // From the left margin track the last step waits for the right edge to pass the right margin's middle.
  if (c0 === 1 && nc0 === cMax && cMax > c0 && snapColumn(m, c1, dx, c1, last) !== last) nc0 = cMax - 1;
  // Rows go by the pitch (FE:R3) and stop at the top.
  const nr0 = max(1, snapRow(m, r0, top - home.y));
  put(next, 'target', [nr0, nc0, nr0 + h, nc0 + w]);
  put(next, 'ghost', { x: left, y: top, width: home.width, height: home.height });
  put(next, 'axis', axis);
  return next;
}

/** A copy of own enumerable data, shared objects kept shared. @param {Reads} reads @param {Map<object, unknown>} done
 * @param {unknown} v @param {number} depth */
function copyOf(reads, done, v, depth) {
  if (typeof v === 'function' || typeof v === 'symbol') return undefined;
  if (v === null || typeof v !== 'object') return v;
  if (apply(mapHas, done, [v])) return apply(mapGet, done, [v]);
  const list = listOf(reads, v), keys = list === null ? keysOf(v) : [];
  /** @type {any} */ const out = list === null ? {} : [];
  apply(mapSet, done, [v, out]);
  if (depth > 64) return out;
  for (let i = 0; list !== null && i < list.length; i++) put(out, i, copyOf(reads, done, list[i], depth + 1));
  for (let i = 0; i < keys.length; i++) {
    const e = typeof keys[i] === 'string' ? entryOf(reads, v, keys[i]) : null;
    if (e !== null && e.enumerable) put(out, keys[i], copyOf(reads, done, e.value, depth + 1));
  }
  return out;
}

/**
 * The drop: one `place` op to the target, or null when it lands where it started, or a state that cannot be read.
 * A derived frame's op carries a copy of its derived boxes, which pin it (docs/SEAMS.md seam 2 rule 1).
 * @param {MoveState} state @returns {import('../../ops/place.js').PlaceOp | null}
 */
export function endMove(state) {
  /** @type {Reads} */ const reads = new SavedMap();
  const sid = own(reads, state, 'sid'), frame = own(reads, state, 'frame'), id = own(reads, state, 'id');
  const orig = own(reads, state, 'orig'), target = own(reads, state, 'target');
  const o = listOf(reads, orig), t = target === orig ? o : listOf(reads, target);
  if (o === null || t === null) return null;
  let moved = false;
  for (let i = 0; i < o.length; i++) if (o[i] !== (i < t.length ? t[i] : undefined)) moved = true;
  if (!moved) return null;
  const derived = own(reads, state, 'derived');
  return /** @type {any} */ ({ op: 'place', section: sid, frame, id, area: t,
    ...(derived && { derived: copyOf(reads, new SavedMap(), derived, 0) }) });
}
