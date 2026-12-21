// The compact frame a wide-only section implies (src/model/place.js), as the arrangement verbs store it and take it
// out (src/ops/place.js, which refuses what these return no result for). Each mutates the section it is given, read
// as own data by one reader per call (implied-frame-read.js): each object is asked for its keys and descriptors at
// most once, nothing inherited, no accessor run, and a trap that throws gives no result. Past the reader's budget or
// depth the call gives its usual empty answer: false, or null.
import { COMPACT_COLS } from '../model/place.js';
import { copy, field, forget, has, put, read, reader } from './implied-frame-read.js';

const deleteKey = Reflect.deleteProperty, define = Reflect.defineProperty, apply = Reflect.apply;

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./implied-frame-read.js').Reader} Reader */
/** @typedef {import('./implied-frame-read.js').Entry} Entry */

/** The section's own layout's own frames, any enumerability, and their read entry.
 * @param {Reader} r @param {unknown} section */
function framesOf(r, section) {
  const layout = field(read(r, section, 0), 'layout', false);
  const value = field(read(r, layout, 1), 'frames', false);
  return { __proto__: null, value, entry: read(r, value, 2) };
}

/** Whether frames read as `entry` keep a wide reference frame, as place.js's isImpliedFrame asks: a record whose own
 * enumerable `wide` is a record whose own enumerable `ref` is true. @param {Reader} r @param {Entry | null} entry */
function wideRef(r, entry) {
  if (entry === null || entry.list) return false;
  const wide = read(r, field(entry, 'wide', true), 3);
  return wide !== null && !wide.list && field(wide, 'ref', true) === true;
}

/** A frame's own enumerable cols, pin and places, in a record with no prototype; null when it holds any other
 * enumerable string key or an accessor, is no object, or a trap throws. @param {Reader} r @param {unknown} frame */
function frameData(r, frame) {
  const entry = read(r, frame, 3);
  if (entry === null) return null;
  /** @type {Record<string, unknown>} */ const data = { __proto__: null };
  for (let i = 0; i < entry.keys.length; i++) {
    const key = entry.keys[i], f = entry.fields[key];
    if (!f.enumerable) continue;
    if ((key !== 'cols' && key !== 'pin' && key !== 'places') || !f.data) return null;
    put(data, key, f.value);
  }
  return data;
}

/** A stored pin or places as the inverse carries them, the shape pin-frame takes: absent or null is null, an object
 * that is no list a copy of its own data, and anything else, or one a trap makes unreadable, undefined.
 * @param {Reader} r @param {unknown} value */
function carried(r, value) {
  if (value === undefined || value === null) return null;
  const entry = read(r, value, 4);
  return entry === null || entry.list ? undefined : copy(r, value, 4);
}

/** Runs `body` with a fresh reader; its own stop token gives `empty`. @template T @param {T} empty
 * @param {(r: Reader) => T} body @returns {T} */
function guarded(empty, body) {
  const r = reader();
  try {
    return body(r);
  } catch (error) {
    if (error === r.stop) return empty;
    throw error;
  }
}

/**
 * Stores the compact frame `section` implies under `name`, as `{ cols: 8 }`, when it implies one. Says whether it did:
 * then the op's inverse carries `implied: true` and takes the frame out again. The frames record is read once and
 * the frame defined on it, so an inherited setter never runs and a read-only inherited one never blocks it.
 * @param {Section} section @param {unknown} name
 */
export function storeImplied(section, name) {
  if (name !== 'compact') return false;
  return guarded(false, (r) => {
    const frames = framesOf(r, section);
    if (frames.entry === null || has(frames.entry, 'compact', true) || !wideRef(r, frames.entry)) return false;
    const entry = { __proto__: null, value: { cols: COMPACT_COLS }, writable: true, enumerable: true,
      configurable: true };
    try {
      return !!apply(define, undefined, [frames.value, name, entry]);
    } catch {
      return false;
    }
  });
}

/**
 * For pin-frame `implied: true`: takes the stored frame `frame` out, so the section implies it again, and returns the
 * pin-frame that stores it back. Null, with the section left changed, unless `implied` is true and storing the frame
 * again gives back exactly this frame: compact, 8 columns, nothing but pin and places, next to a wide reference frame.
 * The op, the section and the frame are read as own data; `implied` that is not the op's own is not true. Its pin
 * and places come back as copies pin-frame takes: null, or an own-data copy of an object; anything else is no result.
 * @param {Section} section @param {{ frame: string, implied?: unknown }} op
 */
export function takeOutImplied(section, op) {
  return guarded(null, (r) => {
    const o = read(r, op, 0);
    if (field(o, 'implied', false) !== true) return null;
    const name = field(o, 'frame', false);
    if (typeof name !== 'string') return null;
    const frames = framesOf(r, section), at = frames.value;
    const f = frames.entry === null ? null : frameData(r, field(frames.entry, name, false));
    if (at === null || typeof at !== 'object') return null;
    try {
      if (!apply(deleteKey, undefined, [at, name])) return null;
    } catch {
      return null;
    }
    if (frames.entry !== null) forget(r, frames.entry, name);
    if (f === null || f.cols !== COMPACT_COLS || name !== 'compact' || !wideRef(r, frames.entry)) return null;
    const pin = carried(r, f.pin), places = carried(r, f.places);
    if (pin === undefined || places === undefined) return null;
    return { op: 'pin-frame', frame: name, pin, places };
  });
}
