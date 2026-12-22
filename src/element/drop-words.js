// What a drop says once it is saved. The page shows where the blocks went, but not that the other page changed too,
// that they went out of a row, or that they cover others.
import { outOfRow, pageFollows, partPlace } from '../canvas/article-said.js';
import { overlapSaid } from '../canvas/landed-said.js';

/** @typedef {import('../model/types.js').Section} Section */

/** The words, or '' when the page shows it all.
 * @param {Section} before @param {Section} now @param {string} frame @param {string[]} ids the blocks carried
 * @param {any[]} ops @param {string} label @param {{ left?: number }} [planned] a drop on the grid, where blocks are
 * counted as they are drawn. `left`: they stand above (-1) or below (1) their old row
 * @param {import('../model/bound-display.js').FieldTitles} [fields] */
export function dropWords(before, now, frame, ids, ops, label, planned, fields) {
  const follows = ops.some(({ op }) => op === 'move-block') ? pageFollows(before, now, frame) : '';
  if (planned?.left) return `${label}${outOfRow(planned.left)}${follows}`;
  if (follows) return `${label}. ${partPlace(now, ids, planned ? frame : '')}${follows}`;
  // A free drop can land on words it didn't cover before, or leave them clear: said as a key says it, once.
  const copies = ops.flatMap(({ op, block }) => op === 'insert-after' ? [block.id] : []);
  const over = overlapSaid(now, frame, copies.length ? copies : ids, before, fields, false, true);
  return over && `${label}. ${over}`;
}
