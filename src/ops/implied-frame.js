// The compact frame a wide-only section implies (src/model/place.js), as the arrangement verbs store it and take it
// out (src/ops/place.js, which refuses what these return no result for). Each mutates the section it is given, read
// as own data: one read of each field, nothing inherited, no accessor run, and a trap that throws gives no result.
import { COMPACT_COLS, isImpliedFrame } from '../model/place.js';
import { copyOwn, isList } from '../model/own-data.js';

/** @typedef {import('../model/types.js').Section} Section */

/** One read of `value`'s own data property `key`: inherited, an accessor, no object or a throwing trap is undefined.
 * @param {unknown} value @param {string} key */
function own(value, key) {
  try {
    const entry = Reflect.getOwnPropertyDescriptor(/** @type {object} */ (value), key);
    return entry !== undefined && Object.hasOwn(entry, 'value') ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** A frame's own enumerable cols, pin and places, each read once, in a record with no prototype; null when it holds
 * any other enumerable key or an accessor, is no object, or a trap throws. @param {unknown} frame */
function frameData(frame) {
  try {
    const keys = Reflect.ownKeys(/** @type {object} */ (frame));
    const data = Object.create(null);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i], entry = Reflect.getOwnPropertyDescriptor(/** @type {object} */ (frame), key);
      if (typeof key !== 'string' || entry === undefined || entry.enumerable !== true) continue;
      if ((key !== 'cols' && key !== 'pin' && key !== 'places') || !Object.hasOwn(entry, 'value')) return null;
      data[key] = entry.value;
    }
    return data;
  } catch {
    return null;
  }
}

/** A stored pin or places as the inverse carries them, the shape pin-frame takes: absent or null is null, an object
 * that is no list a copy of its own data, and anything else, or one a trap makes unreadable, undefined.
 * @param {unknown} value */
function carried(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || isList(value)) return undefined;
  try {
    return copyOwn(value);
  } catch {
    return undefined;
  }
}

/**
 * Stores the compact frame `section` implies under `name`, as `{ cols: 8 }`, when it implies one. Says whether it did:
 * then the op's inverse carries `implied: true` and takes the frame out again. The frames record is read once and
 * the frame defined on it, so an inherited setter never runs and a read-only inherited one never blocks it.
 * @param {Section} section @param {unknown} name
 */
export function storeImplied(section, name) {
  const frames = own(own(section, 'layout'), 'frames'), at = { layout: { frames } };
  if (typeof name !== 'string' || !isImpliedFrame(at, name)) return false;
  const entry = { value: { cols: COMPACT_COLS }, writable: true, enumerable: true, configurable: true };
  try {
    return Reflect.defineProperty(/** @type {object} */ (frames), name, Object.assign(Object.create(null), entry));
  } catch {
    return false;
  }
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
  if (own(op, 'implied') !== true) return null;
  const name = own(op, 'frame'), frames = own(own(section, 'layout'), 'frames');
  if (typeof name !== 'string') return null;
  const f = frameData(own(frames, name));
  try {
    if (!Reflect.deleteProperty(/** @type {object} */ (frames), name)) return null;
  } catch {
    return null;
  }
  if (f === null || f.cols !== COMPACT_COLS || !isImpliedFrame({ layout: { frames } }, name)) return null;
  const pin = carried(f.pin), places = carried(f.places);
  if (pin === undefined || places === undefined) return null;
  return { op: 'pin-frame', frame: name, pin, places };
}
