// Frame helpers for place and pin-frame (place.js). Pinning Compact and restoring its order belong to the same
// reversible edit. They run on the copies place.js's reader made (place-read.js): every read is of an own key, every
// write is defined, and no built-in is looked up at call time.
import { putPlace } from '../model/place.js';
import { storeImplied, takeOutImplied } from './implied-frame.js';
import { OpRefused, has, isRecord, own, put, shown } from './place-read.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {Record<string, unknown>} Data a record a reader copied */

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, create = Object.create, remove = Reflect.deleteProperty;
const setProto = Reflect.setPrototypeOf;

/** @param {Data} record @param {string} key */
export const drop = (record, key) => apply(remove, undefined, [record, key]);

/** The own frame an op names, or a refusal. @param {Data} section @param {unknown} name @returns {Data} */
function storedFrame(section, name) {
  const frames = own(own(section, 'layout'), 'frames');
  const f = isRecord(frames) && typeof name === 'string' ? own(frames, name) : undefined;
  if (!isRecord(f)) throw new OpRefused('frame', `${shown(name)} is not a frame of this section`);
  return f;
}

/** The frame an op names; stores first a compact frame the section implies, with no prototype, so `f.places`
 * never reaches Object.prototype. @param {Data} section @param {unknown} name */
export function frameOf(section, name) {
  const implied = storeImplied(/** @type {Section} */ (section), name), f = storedFrame(section, name);
  if (implied) apply(setProto, undefined, [f, null]);
  return { implied, f };
}

/** @param {unknown} v */
const isOrder = (v) => v === null || v === 'article' || v === 'separate';

/** set-compact-order: `null` takes the choice out. @param {Data} section @param {Data} op */
export function setCompactOrder(section, op) {
  const layout = /** @type {Data} */ (own(section, 'layout'));
  const order = own(op, 'order'), old = has(layout, 'compactOrder') ? own(layout, 'compactOrder') : null;
  if (!isOrder(old) || !isOrder(order))
    throw new OpRefused('compact-order', 'Compact order must be article or separate');
  if (order === null) drop(layout, 'compactOrder');
  else put(layout, 'compactOrder', order);
  return { op: 'set-compact-order', order: old };
}

/** The pin-frame that puts frame `f` back. A first placement also pins its derived frame: its inverse restores the
 * original order note instead of asking for a fresh reset to article order.
 * @param {Data} section @param {unknown} frame @param {Data} f @returns {Data} */
export function pinInverse(section, frame, f) {
  const layout = own(section, 'layout'), places = own(f, 'places');
  /** @type {Data} */ const inverse = { op: 'pin-frame', frame, pin: own(f, 'pin') ?? null, places: places ?? null };
  if (frame === 'compact' && own(layout, 'article') === true && !places && isRecord(layout)
    && has(layout, 'compactOrder')) put(inverse, 'compactOrder', own(layout, 'compactOrder'));
  return inverse;
}

/** pin-frame `implied: true`: takes out a compact frame an edit stored. @param {Data} section @param {Data} op */
export function undoImplied(section, op) {
  const name = own(op, 'frame');
  const inverse = storedFrame(section, name) && takeOutImplied(/** @type {Section} */ (section),
    /** @type {{ frame: string }} */ (/** @type {unknown} */ (op)));
  if (!inverse) throw new OpRefused('implied', `${shown(name)} is not an implied frame`);
  return withPinOrder(section, op, inverse);
}

/** Pinning or unpinning Compact in an article also sets its order: an explicit `compactOrder` restores that choice,
 * and a plain unpin resets `separate` to `article`. The inverse carries the order it replaced.
 * @param {Data} section @param {Data} op @param {object} inverse */
export function withPinOrder(section, op, inverse) {
  const layout = own(section, 'layout');
  if (own(op, 'frame') !== 'compact' || own(layout, 'article') !== true) return inverse;
  const compact = own(own(layout, 'frames'), 'compact');
  const reset = !!compact && !own(compact, 'places') && own(layout, 'compactOrder') === 'separate';
  const order = has(op, 'compactOrder') ? own(op, 'compactOrder') : reset ? 'article' : undefined;
  if (order === undefined) return inverse;
  const back = setCompactOrder(section, { __proto__: null, op: 'set-compact-order', order });
  put(inverse, 'compactOrder', back.order);
  return inverse;
}

/** Writes one place, keeping fields the op leaves out, in their order: area, z, then the rest.
 * @param {Data} places @param {unknown} id @param {Data} op */
export function writePlace(places, id, op) {
  const prior = own(places, /** @type {string} */ (id)), old = isRecord(prior) ? prior : create(null);
  const z = has(op, 'z') && own(op, 'z') !== undefined ? own(op, 'z') : own(old, 'z');
  const place = create(null), focal = own(op, 'focal');
  put(place, 'area', own(op, 'area'));
  if (z !== undefined && z !== null) put(place, 'z', z);
  const keys = apply(ownKeys, undefined, [old]);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key === 'area' || key === 'z' || (key === 'focal' && focal === null)) continue;
    put(place, key, key === 'focal' && focal !== undefined ? focal : own(old, key));
  }
  if (focal !== undefined && focal !== null && !has(old, 'focal')) put(place, 'focal', focal);
  putPlace(places, /** @type {string} */ (id), place);
}
