// Whether a wide page is read as it is drawn, with columns or without, even or uneven: no block is read before one that
// stands above it in the same columns. And where a block has to be read for that to be so.
import { canvasRows, frameAt } from './frames.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ id: string, area: number[] }} Cell */

/** The blocks with their wide places, in the order they are read. Null on a page that has no say here: no article, or
 * blocks held together by a relation. @param {Section} section @returns {Cell[] | null} */
export function readCells(section) {
  const wide = section.layout.frames.wide;
  if (section.layout.article !== true || !wide?.ref || !wide.places || section.layout.relations?.length) return null;
  const { rows } = canvasRows(section, 'wide', frameAt(section, 'wide').cols);
  return section.blocks.map(({ id }, i) => ({ id, area: rows[i].area }));
}

/** Whether these are read from the top down in every column. @param {Cell[]} cells */
export function readsDown(cells) {
  /** The lowest top so far, by column. @type {number[]} */ const tops = [];
  return cells.every(({ area: [top, left, , right] }) => {
    for (let col = left; col < right; col++) {
      if (top < (tops[col] ?? 0)) return false;
      tops[col] = top;
    }
    return true;
  });
}

/** `cells` with `id` where it has to be read: after all that stands above it in its columns and before all below, and
 * no further than that. The same list when it is there already, or when there is no such place.
 * @param {Cell[]} cells @param {string} id */
export function readRight(cells, id) {
  const at = cells.findIndex((cell) => cell.id === id), rest = cells.filter((_, i) => i !== at), { area } = cells[at];
  let from = 0, to = rest.length;
  rest.forEach(({ area: other }, i) => {
    if (other[1] >= area[3] || area[1] >= other[3]) return;
    if (other[0] < area[0]) from = i + 1;
    else if (other[0] > area[0]) to = Math.min(to, i);
  });
  const next = Math.min(Math.max(at, from), to);
  if (from > to || next === at) return cells;
  return [...rest.slice(0, next), cells[at], ...rest.slice(next)];
}

/** The blocks that are read in another place than they stand, one by one until the page is
 * read as it is drawn. The first alone is named when it is the only one.
 * @param {Section} section @returns {string[]} */
export function readElsewhere(section) {
  let cells = readCells(section);
  if (!cells || readsDown(cells)) return [];
  const alone = cells.find(({ id }) => readsDown(readRight(/** @type {Cell[]} */ (cells), id)));
  if (alone) return [alone.id];
  /** @type {string[]} */ const out = [];
  for (const { id } of cells) {
    const next = readRight(cells, id);
    if (next !== cells) out.push(id);
    cells = next;
  }
  return out;
}
