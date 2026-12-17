// A figure's shape before its picture loads, so Web keeps the figure's box and the page does not move when the
// picture arrives, fails or is refused. Two authored fields give it:
// - `aspect`, a shape lock: '16:9', '4:3', '1:1' or '3:4'. The picture is cropped to it (cover) in every frame, around
//   the frame's focal point when the place has one, else the centre. 'auto', or no lock, keeps the picture's shape.
// - `width` and `height`, the picture's own size in pixels (the figure and image contracts name both). Read from the
//   slot whose source is drawn (`figureSource`: the block, then `child`, then `content`), so a size never describes
//   another slot's picture. Web reserves that shape while it loads.
// Only own enumerable data properties count: a getter, a hidden or inherited key or a prototype name such as
// 'constructor' gives none, and each is read once. A malformed value (a string, NaN, 0, a negative, Infinity, a
// fraction, one of the pair alone) gives none either, so the figure keeps its natural shape rather than a box the
// author did not mean. A slot a proxy trap makes unreadable gives none and throws nothing. No member a page could
// replace on a prototype is leaned on: String's trim is taken once, at load.

import { isRecord } from './binding.js';

const trim = String.prototype.trim;

/** Each supported lock as [width, height]. A null prototype, so 'constructor' or '__proto__' is never a lock. */
export const ASPECT_LOCKS = Object.freeze(Object.assign(Object.create(null), {
  '16:9': Object.freeze([16, 9]), '4:3': Object.freeze([4, 3]), '1:1': Object.freeze([1, 1]),
  '3:4': Object.freeze([3, 4]),
}));

/** @typedef {readonly [number, number]} Ratio */
/** @typedef {{ width: number, height: number }} PixelSize */
/** @typedef {{ lock: Ratio | null, size: PixelSize | null }} FigureShape */

/** An own enumerable data property of a record, read once: never a getter, a hidden or inherited key, or a value
 * Object.prototype plants on the descriptor. A trap that throws gives none. @param {unknown} record
 * @param {string} key */
function ownValue(record, key) {
  try {
    const found = isRecord(record) ? Object.getOwnPropertyDescriptor(record, key) : undefined;
    return found !== undefined && found.enumerable === true && Object.hasOwn(found, 'value') ? found.value : undefined;
  } catch {
    return undefined;
  }
}

/** A picture size in whole pixels. @param {unknown} value @returns {value is number} */
const pixels = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** @param {unknown} value */
const filled = (value) => typeof value === 'string' && Reflect.apply(trim, value, []) !== '';

/**
 * The record whose picture a figure draws, as `figureSource` picks it: the block's own `src`, else a `child`
 * record's, else a `content` record's. A string `content` is a bare source, so the block holds its size.
 * @param {unknown} block
 */
function drawnSlot(block) {
  if (filled(ownValue(block, 'src'))) return block;
  const child = ownValue(block, 'child');
  if (filled(ownValue(child, 'src'))) return child;
  const content = ownValue(block, 'content');
  if (filled(ownValue(content, 'src'))) return content;
  return block;
}

/**
 * The block's shape lock as [width, height], or null for 'auto', none or a value that is not a supported lock.
 * Never throws.
 * @param {unknown} block @returns {Ratio | null}
 */
export function aspectLock(block) {
  const lock = ownValue(block, 'aspect');
  return typeof lock === 'string' && Object.hasOwn(ASPECT_LOCKS, lock) ? ASPECT_LOCKS[lock] : null;
}

/**
 * The drawn picture's own size, or null unless both `width` and `height` are whole pixels. Never throws.
 * @param {unknown} block @returns {PixelSize | null}
 */
export function pictureSize(block) {
  const slot = drawnSlot(block);
  const width = ownValue(slot, 'width'), height = ownValue(slot, 'height');
  return pixels(width) && pixels(height) ? { width, height } : null;
}

/**
 * Everything Web reads to keep a figure's box: its lock and its picture's size, each read on its own, so a slot that
 * cannot be read costs only what it holds. Never throws.
 * @param {unknown} block @returns {FigureShape}
 */
export function figureShape(block) {
  return { lock: aspectLock(block), size: pictureSize(block) };
}
