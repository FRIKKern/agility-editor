// Whether a wide page is read as it is drawn, with columns or without, even or uneven: no block is read before one that
// stands above it in the same columns. And where a block has to be read for that to be so.
// Blocks that lie on each other keep the order they have, on either page: the one that is read last is drawn on top.
import { canvasRows, frameAt } from './frames.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ id: string, area: number[] }} Cell */
/** Pairs that keep their order, by id, both ways round. @typedef {Set<string>} Held */

const pair = (/** @type {string} */ a, /** @type {string} */ b) => `${a}\0${b}`;
const beside = (/** @type {number[]} */ a, /** @type {number[]} */ b) => a[1] >= b[3] || b[1] >= a[3];

/** The blocks with their places in `frame`, in the order they are read. @param {Section} section
 * @param {string} frame @returns {Cell[]} */
function cellsIn(section, frame) {
  const drawn = frameAt(section, frame), { rows } = canvasRows(section, frame, drawn?.cols ?? 0);
  return drawn ? section.blocks.map(({ id }, i) => ({ id, area: rows[i].area })) : [];
}

/** The same on the wide page. Null on a page that has no say here: no article, or blocks held together by a relation.
 * @param {Section} section @returns {Cell[] | null} */
export function readCells(section) {
  const wide = section.layout.frames.wide;
  if (section.layout.article !== true || !wide?.ref || !wide.places || section.layout.relations?.length) return null;
  return cellsIn(section, 'wide');
}

/** The blocks that lie on each other on one of these pages, wide or on the phone. @param {Section[]} pages
 * @returns {Held} */
export function heldTogether(...pages) {
  /** @type {Held} */ const held = new Set();
  for (const page of pages) for (const frame of ['wide', 'compact']) {
    const down = cellsIn(page, frame).sort((a, b) => a.area[0] - b.area[0]);
    down.forEach(({ id, area }, i) => {
      for (let j = i + 1; j < down.length && down[j].area[0] < area[2]; j++) {
        if (beside(area, down[j].area)) continue;
        held.add(pair(id, down[j].id));
        held.add(pair(down[j].id, id));
      }
    });
  }
  return held;
}

/** Whether these are read from the top down in every column. @param {Cell[]} cells @param {() => Held} heldBy */
export function readsDown(cells, heldBy) {
  /** The lowest top so far, by column. @type {number[]} */ const tops = [];
  const down = cells.every(({ area: [top, left, bottom, right] }) => {
    for (let col = left; col < right; col++) {
      if ((tops[col] ?? 0) >= bottom) return false;
      tops[col] = Math.max(tops[col] ?? 0, top);
    }
    return true;
  });
  if (down) return true;
  const held = heldBy();
  return held.size > 0 && cells.every(({ id, area }, i) => cells.every((other, j) => j >= i
    || beside(area, other.area) || other.area[0] < area[2] || held.has(pair(id, other.id))));
}

/** `cells` with `id` where it has to be read: after all that stands above it in its columns and before all below, and
 * no further than that. The same list when it is there already, or when there is no such place.
 * @param {Cell[]} cells @param {string} id @param {Held} held */
export function readRight(cells, id, held) {
  const at = cells.findIndex((cell) => cell.id === id), rest = cells.filter((_, i) => i !== at), { area } = cells[at];
  let from = 0, to = rest.length;
  rest.forEach((other, i) => {
    const kept = held.has(pair(id, other.id));
    if (!kept && beside(area, other.area)) return;
    if (kept ? i < at : other.area[2] <= area[0]) from = i + 1;
    else if (kept || other.area[0] >= area[2]) to = Math.min(to, i);
  });
  const next = Math.min(Math.max(at, from), to);
  if (from > to || next === at) return cells;
  return [...rest.slice(0, next), cells[at], ...rest.slice(next)];
}

/** The reading order put right: each block that is read in another place than it stands is read there, and the others
 * keep their order. The same list when nothing has to be moved, or nothing can. @param {Cell[]} cells
 * @param {Held} held @returns {Cell[]} */
export function putRight(cells, held) {
  const down = (/** @type {Cell[]} */ list) => readsDown(list, () => held);
  if (down(cells)) return cells;
  for (const { id } of cells) {
    const one = readRight(cells, id, held);
    if (one !== cells && down(one)) return one;
  }
  let now = cells;
  for (let i = 0; i < cells.length && !down(now); i++) {
    const was = now;
    now = cells.reduce((list, { id }) => readRight(list, id, held), now);
    if (now === was) break;
  }
  return now;
}
