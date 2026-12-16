// The compact frame a wide-only section implies (src/model/place.js), as the arrangement verbs store it and take it
// out (src/ops/place.js, which refuses what these return no result for). Each mutates the section it is given.
import { COMPACT_COLS, frameAt, isImpliedFrame } from '../model/place.js';

/** @typedef {import('../model/types.js').Section} Section */

/**
 * Stores the compact frame `section` implies under `name`, as `{ cols: 8 }`, when it implies one. Says whether it did:
 * then the op's inverse carries `implied: true` and takes the frame out again.
 * @param {Section} section @param {unknown} name
 */
export function storeImplied(section, name) {
  if (typeof name !== 'string' || !isImpliedFrame(section, name)) return false;
  section.layout.frames[name] = /** @type {import('../model/types.js').Frame} */ (frameAt(section, name));
  return true;
}

/**
 * For pin-frame `implied: true`: takes the stored frame `frame` out, so the section implies it again, and returns the
 * pin-frame that stores it back. Null, with the section left changed, unless `implied` is true and storing the frame
 * again gives back exactly this frame: compact, 8 columns, nothing but pin and places, next to a wide reference frame.
 * @param {Section} section @param {{ frame: string, implied?: unknown }} op
 */
export function takeOutImplied(section, { frame: name, implied }) {
  if (implied !== true) return null;
  const frames = section.layout.frames;
  const f = frames[name];
  const own = Object.keys(f).every((k) => k === 'cols' || k === 'pin' || k === 'places');
  delete frames[name];
  if (!own || f.cols !== COMPACT_COLS || !isImpliedFrame(section, name)) return null;
  return { op: 'pin-frame', frame: name, pin: f.pin ?? null, places: f.places ?? null };
}
