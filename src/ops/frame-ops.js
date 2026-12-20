// Pinning Compact and restoring its order belong to the same reversible edit.
import { isObject, OpRefused } from './arrange-guards.js';
import { storeImplied, takeOutImplied } from './implied-frame.js';

/** @import { Frame, Section } from '../model/types.js' */
/** @import { CompactOrderOp, PinFrameOp } from './place.js' */

/** The own frame an op names (`__proto__` names none), or a refusal. @param {Section} section @param {unknown} name */
function storedFrame({ layout: { frames } }, name) {
  const f = isObject(frames) && typeof name === 'string' && Object.hasOwn(frames, name) ? frames[name] : undefined;
  if (!isObject(f)) throw new OpRefused('frame', `${name} is not a frame of this section`);
  return f;
}

/** The frame an op names; stores first a compact frame the section implies. @param {Section} section */
export function frameOf(section, /** @type {unknown} */ name) {
  return { implied: storeImplied(section, name), f: storedFrame(section, name) };
}

/** @param {Section} section @param {CompactOrderOp} op */
export function setCompactOrder(section, op) {
  const { layout } = section;
  const order = op.order, old = Object.hasOwn(layout, 'compactOrder') ? layout.compactOrder : null;
  for (const value of [old, order]) {
    if (value !== null && value !== 'article' && value !== 'separate')
      throw new OpRefused('compact-order', 'Compact order must be article or separate');
  }
  if (order === null) delete layout.compactOrder;
  else layout.compactOrder = order;
  return { op: 'set-compact-order', order: old };
}

/** A first placement also pins its derived frame. Its inverse restores the original order note
 * instead of asking for a fresh reset to article order.
 * @param {Section} section @param {string} frame @param {Frame} f @param {boolean} implied
 * @returns {PinFrameOp} */
export function pinInverse({ layout }, frame, f, implied) {
  /** @type {PinFrameOp} */
  const inverse = { op: 'pin-frame', frame, pin: f.pin ?? null, places: f.places ?? null };
  if (implied) inverse.implied = true;
  if (frame === 'compact' && layout.article === true && !f.places && Object.hasOwn(layout, 'compactOrder'))
    inverse.compactOrder = layout.compactOrder;
  return inverse;
}

/** @param {Section} section @param {PinFrameOp} op */
function changeFrame(section, op) {
  if (op.implied !== undefined) {
    const inverse = storedFrame(section, op.frame) && takeOutImplied(section, op);
    if (!inverse) throw new OpRefused('implied', `${op.frame} is not an implied frame`);
    return inverse;
  }
  const { f, implied } = frameOf(section, op.frame);
  if (op.pin !== null && !isObject(op.pin)) throw new OpRefused('pin', 'pin-frame takes { by, reason } or null');
  const inverse = pinInverse(section, op.frame, f, implied);
  let places = op.places;
  if (places === undefined) places = op.pin === null ? null : f.places;
  if (places === undefined) throw new OpRefused('derived', `${op.frame} is derived: pinning it needs its boxes`);
  delete f.pin;
  delete f.places;
  if (op.pin !== null) f.pin = structuredClone(op.pin);
  if (places !== null) f.places = structuredClone(places);
  return inverse;
}

/** @param {Section} section @param {PinFrameOp} op */
export function pinFrame(section, op) {
  const inverse = changeFrame(section, op);
  const { layout } = section;
  if (op.frame !== 'compact' || layout.article !== true) return inverse;
  const compact = layout.frames.compact;
  const reset = compact && !compact.places && layout.compactOrder === 'separate';
  const order = Object.hasOwn(op, 'compactOrder') ? op.compactOrder : reset ? 'article' : undefined;
  if (order === undefined) return inverse;
  const back = setCompactOrder(section, { op: 'set-compact-order', order });
  return { ...inverse, compactOrder: back.order };
}
