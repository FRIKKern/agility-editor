// What figure.js reads from a figure block, a place and the markup options, as own data with every built-in taken at
// module load. The block is described once per call (and its `child` and `content` records once each). From that one
// read come the drawn source (as bound-display.js picks it), the frame's words, the shape lock and the picture size
// (as media-aspect.js reads them), and the caption (block-words.js, on the copy). A place's focal point is a list of
// exactly two own finite numbers, its keys, length and items each described once. No getter, setter or prototype
// member runs or supplies a value, a revoked or throwing proxy is no data, and a throwing escaper writes no words.
import { ASPECT_LOCKS } from '../model/media-aspect.js';
import { isList, ownData } from '../model/own-data.js';

/** @typedef {readonly [number, number]} Ratio */
/** @typedef {{ width: number, height: number }} PixelSize */
/** @typedef {{ data: Record<string, unknown>, source: unknown, words: string, lock: Ratio | null,
 * size: PixelSize | null }} FigureRead */
/** @typedef {{ x: number, y: number }} FocalRead */

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor;
const create = Object.create, freeze = Object.freeze, hasOwn = Object.hasOwn, define = Reflect.defineProperty;
const isFinite = Number.isFinite, isSafe = Number.isSafeInteger, toNumber = Number;
const toPrecision = Number.prototype.toPrecision, trim = String.prototype.trim, max = Math.max, min = Math.min;

const NONE = freeze(create(null));

/** Defines `value` at `key` as plain data, so no prototype setter runs. @param {object} target
 * @param {string} key @param {unknown} value */
function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** Whether `value` is an object that is no list; a revoked proxy is none. @param {unknown} value */
const isRecordValue = (value) => value !== null && typeof value === 'object' && !isList(value);

/** A record's own data, read once; a list, any other value or an unreadable one has none.
 * @param {unknown} value @returns {Record<string, unknown>} */
export const record = (value) => (isRecordValue(value) && ownData(value)) || NONE;

/** A string with words in it. @param {unknown} value */
const filled = (value) => typeof value === 'string' && apply(trim, value, []) !== '';

/** A picture size in whole pixels. @param {unknown} value @returns {value is number} */
const pixels = (value) => typeof value === 'number' && apply(isSafe, undefined, [value]) && value > 0;

/** One read of a figure block: its own data and everything drawn from it. @param {unknown} block
 * @returns {FigureRead} */
export function readFigure(block) {
  const data = record(block), child = record(data.child), content = data.content;
  const inner = isRecordValue(content) ? record(content) : NONE;
  const choices = [data.src, child.src, isRecordValue(content) ? inner.src : content];
  let source;
  for (let i = 0; i < 3 && source === undefined; i++) if (filled(choices[i])) source = choices[i];
  const slot = filled(data.src) ? data : filled(child.src) ? child : filled(inner.src) ? inner : data;
  const aspect = data.aspect, width = slot.width, height = slot.height;
  const lock = typeof aspect === 'string' && apply(hasOwn, undefined, [ASPECT_LOCKS, aspect])
    ? /** @type {Ratio} */ (ASPECT_LOCKS[aspect]) : null;
  /** @type {PixelSize | null} */ let size = null;
  if (pixels(width) && pixels(height)) {
    size = create(null);
    put(/** @type {object} */ (size), 'width', width);
    put(/** @type {object} */ (size), 'height', height);
  }
  const alt = data.alt ?? inner.alt ?? child.alt;
  const words = (data.type !== 'figure' && data.type !== 'image') || source !== undefined ? ''
    : typeof alt === 'string' && filled(alt) ? alt : 'No image yet';
  return /** @type {FigureRead} */ (/** @type {unknown} */ ({ __proto__: null, data, source, words, lock, size }));
}

/** A place's focal point: an own list of exactly two own finite numbers, else null. Its keys, length and each item
 * are described once; an accessor, a hole, a stray index or a trap's throw is none. @param {unknown} place
 * @returns {FocalRead | null} */
export function readFocal(place) {
  const focal = record(place).focal;
  if (!isList(focal)) return null;
  const at = create(null);
  let length = -1, count = 0;
  try {
    const keys = apply(ownKeys, undefined, [focal]);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') continue;
      const entry = apply(describe, undefined, [focal, key]);
      if (entry === undefined || !apply(hasOwn, undefined, [entry, 'value'])) return null;
      if (key === 'length') length = entry.value;
      else if (key === '0' || key === '1') {
        if (entry.enumerable !== true || !apply(isFinite, undefined, [entry.value])) return null;
        put(at, key, entry.value);
        count++;
      } else if (toNumber(key) >= 0 && `${toNumber(key)}` === key) return null;
    }
  } catch {
    return null;
  }
  if (length !== 2 || count !== 2) return null;
  return /** @type {FocalRead} */ (/** @type {unknown} */ ({ __proto__: null, x: at[0], y: at[1] }));
}

/** A coordinate clamped to the image, as a percentage to 15 digits. @param {number} value */
const percent = (value) => toNumber(apply(toPrecision, max(0, min(1, value)) * 100, [15]));

/** The CSS object-position of a focal point. @param {FocalRead} focal */
export const focalPosition = (focal) => `${percent(focal.x)}% ${percent(focal.y)}%`;

/** An escaper that writes no words when the page's escaper is none, throws or returns no string.
 * @param {unknown} escape @returns {(text: unknown) => string} */
export function safeEscape(escape) {
  return (text) => {
    if (typeof escape !== 'function') return '';
    try {
      const out = apply(escape, undefined, [text]);
      return typeof out === 'string' ? out : '';
    } catch {
      return '';
    }
  };
}
