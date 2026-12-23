// What a drop says once it is saved. The page shows where the blocks went, but not that the other page changed too,
// that they went out of a row, or that they cover others.
import { drawnOrder } from '../canvas/article-order.js';
import { movedSaid, partName } from '../canvas/article-said.js';
import { overlapShown } from '../canvas/landed-said.js';
import { placedAsDrawn } from '../canvas/phone-places.js';
import { phoneOrder } from '../canvas/phone-order.js';
import { rowFlow } from '../canvas/row-groups.js';
import { moveSaid, moveShort } from './move-said.js';

/** @typedef {import('../model/types.js').Section} Section */

/** What a move on the grid of the wide page did to the order, or null: that the phone page follows, or keeps its own.
 * @param {Section} before @param {Section} now @param {string} frame @param {string[]} ids @param {string} label
 * @param {import('../model/bound-display.js').FieldTitles} [fields] */
export function orderSaid(before, now, frame, ids, label, fields) {
  const read = (/** @type {Section} */ page) => page.blocks.map(({ id }) => id).join('\0');
  const turned = read(before) !== read(now)
    || (drawnOrder(before, frame) !== drawnOrder(now, frame) && phoneOrder(now, fields));
  return frame === 'wide' && turned ? movedSaid(before, now, frame, ids, label, { grid: true, fields }) : null;
}

/** The words and how they are shown, or null when the page shows it all. On a page with columns they are what a key
 * says.
 * @param {Section} before @param {Section} now @param {string} frame @param {string[]} ids the blocks carried
 * @param {any[]} ops @param {string} label @param {{ left?: number }} [planned] a drop on the grid, where blocks are
 * counted as they are drawn. `left`: they stand above (-1) or below (1) their old row
 * @param {import('../model/bound-display.js').FieldTitles} [fields]
 * @returns {{ text: string, how?: import('../chrome/said-fit.js').Fewer } | null} */
export function dropWords(before, now, frame, ids, ops, label, planned, fields) {
  const copies = ops.flatMap(({ op, block }) => op === 'insert-after' ? [block.id] : []);
  // A copy has not moved, and the page shows it.
  const rows = planned && !copies.length && rowFlow(placedAsDrawn(before, frame, ids), frame, ids);
  if (rows && !planned.left && drawnOrder(before, frame) === drawnOrder(now, frame)) {
    const text = moveSaid(now, frame, ids, false, fields, before, now);
    return text ? { text, how: moveShort(now, frame, ids, fields, before) } : null;
  }
  if (rows || planned?.left || ops.some(({ op }) => op === 'move-block')) {
    const said = rows ? `Moved ${partName(before, ids, fields)}` : label;
    return movedSaid(before, now, frame, ids, said, { grid: Boolean(planned), left: planned?.left, fields });
  }
  const order = planned && !copies.length && orderSaid(before, now, frame, ids, label, fields);
  if (order) return order;
  // A free drop can land on words it didn't cover before, or leave them clear: said as a key says it, once.
  const over = overlapShown(now, frame, copies.length ? copies : ids, before, fields, true);
  return over && { text: `${label}. ${over.text}`, how: over.how };
}
