// The blocks of a page that have a place in a layout, with what the space round columns (row-air.js) and the column
// limit (column-limit.js) ask of each. Read once as own data: blocks that are missing or odd are left out, no getter
// or prototype supplies one, and no trap stops the drawing.
import { figureCaption, hasText, isMetric } from '../model/block-words.js';
import { ownData, ownList } from '../model/own-data.js';

/** @typedef {{ id: string, area: number[], type: unknown, number: boolean, picture: boolean, source: boolean,
 *   caption: boolean }} Placed `number`: a figure over its label. `source`: a picture has an address or a field.
 *   `caption`: it has words under it, more than spaces */

const apply = Reflect.apply, define = Reflect.defineProperty, isSafeInteger = Number.isSafeInteger;

/** Adds `value` last, as plain data. @template T @param {T[]} list @param {T} value */
export function add(list, value) {
  apply(define, undefined, [list, list.length, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}
/** The own data at the end of `keys`, or undefined. @param {unknown} value @param {string[]} keys @returns {any} */
export function ownAt(value, ...keys) {
  let at = value;
  for (let i = 0; i < keys.length; i++) at = ownData(at)?.[keys[i]];
  return at;
}

/** Four whole grid lines from 1, the first two before the last two; else undefined. @param {unknown} value */
function areaOf(value) {
  const { length, items } = ownList(value);
  if (length !== 4 || items.length !== 4) return undefined;
  for (let i = 0; i < 4; i++) {
    if (!apply(isSafeInteger, undefined, [items[i]]) || /** @type {number} */ (items[i]) < 1) return undefined;
  }
  const area = /** @type {number[]} */ (items);
  return area[0] < area[2] && area[1] < area[3] ? area : undefined;
}

/** In the page's order. @param {unknown} section @param {unknown} places a layout's own @returns {Placed[]} */
export function placedBlocks(section, places) {
  const { items } = ownList(ownAt(section, 'blocks')), at = ownData(places);
  /** @type {Placed[]} */ const out = [];
  for (let i = 0; at && i < items.length; i++) {
    const block = ownData(items[i]), id = block?.id;
    const area = typeof id === 'string' ? areaOf(ownAt(at[id], 'area')) : undefined;
    if (!block || typeof id !== 'string' || !area) continue;
    const { type } = block;
    add(out, { id, area, type, number: isMetric(block), picture: type === 'figure' || type === 'image',
      source: !!block.src || !!block.binding, caption: hasText(figureCaption(block)) });
  }
  return out;
}

/** The same in the order they stand, top to bottom. @param {readonly Placed[]} placed */
export function downwards(placed) {
  /** @type {Placed[]} */ const out = [];
  for (let i = 0; i < placed.length; i++) {
    let at = i;
    add(out, placed[i]);
    for (; at > 0 && out[at - 1].area[0] > placed[i].area[0]; at--) out[at] = out[at - 1];
    out[at] = placed[i];
  }
  return out;
}
