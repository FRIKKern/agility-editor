// The places in the order on a page with things side by side. Two to four blocks beside each other, and what stands
// under them in the same columns, are one place. Grids that overlap or have uneven rows have no places here.
import { articleFlow } from './article-order.js';
import { canvasRows, frameAt } from './frames.js';

/** @import { Area, Section } from '../model/types.js' */
/** @typedef {{ id: string, area: Area }} Cell */
/** @typedef {{ cells: Cell[], top: number, bottom: number, air: number }} Group one place in the order; `air`: the
 * empty rows above it */

const MOST = 4;
/** The columns of a place, from the left: each its first and last line. */
export const columnsOf = (/** @type {Group} */ group) => [...new Set(group.cells
  .map(({ area }) => `${area[1]} ${area[3]}`))].map((key) => key.split(' ').map(Number)).sort((a, b) => a[0] - b[0]);
const apart = (/** @type {number[][]} */ columns) => columns.every((each, i) => !i || columns[i - 1][1] <= each[0]);
export const holds = (/** @type {Group} */ { cells }, /** @type {string} */ id) => cells.some((cell) => cell.id === id);
export const sameColumn = (/** @type {Area} */ a, /** @type {Area} */ b) => a[1] === b[1] && a[3] === b[3];

/** The places in the order from the top down, or null for a grid that is not made of whole rows.
 * @param {Section} section @param {string} frame @returns {Group[] | null} */
export function groupsIn(section, frame) {
  const drawn = frameAt(section, frame), saved = drawn?.places;
  if (!drawn || (saved && !section.blocks.every(({ id }) => Object.hasOwn(saved, id)))) return null;
  const { rows } = canvasRows(section, frame, drawn.cols);
  const cells = section.blocks.map(({ id }, i) => ({ id, area: rows[i].area }))
    .sort((a, b) => a.area[0] - b.area[0] || a.area[1] - b.area[1]);
  /** @type {Group[]} */ const groups = [];
  for (const cell of cells) {
    const [top, , bottom] = cell.area, last = groups[groups.length - 1];
    if (!last || top >= last.bottom) groups.push({ cells: [cell], top, bottom,
      air: last ? top - last.bottom : 0 });
    else if (top === last.top && bottom === last.bottom) last.cells.push(cell);
    else return null;
  }
  if (groups.some((group) => columnsOf(group).length < group.cells.length || !apart(columnsOf(group)))) return null;
  // Rows right under each other in the same columns stay together: a picture, its heading and its text.
  return groups.reduce((/** @type {Group[]} */ done, group) => {
    const last = done[done.length - 1], both = last && { ...last, cells: [...last.cells, ...group.cells],
      bottom: group.bottom };
    const across = Math.max(...[last, group].map((each) => each ? columnsOf(each).length : 0));
    // One of the two is a row already, and the other adds no column to it.
    if (both && across > 1 && columnsOf(both).length === across) done[done.length - 1] = both;
    else done.push(group);
    return done;
  }, []);
}

/** The places in the order when `ids` can move by whole places in `frame`, else null: an article's one column has its
 * own rule. A page without columns, or one that isn't stored as an article, keeps the grid's: there a block can stand
 * beside another by chance, on its way.
 * @param {Section} section @param {string} frame @param {string[]} ids */
export function rowFlow(section, frame, ids) {
  const groups = rowPlaces(section, frame, ids);
  const whole = groups?.every(({ cells }) => {
    const chosen = cells.filter(({ id }) => ids.includes(id)).length;
    return !chosen || chosen === cells.length || ids.length === 1;
  });
  return whole ? groups : null;
}

/** The places themselves, also when `ids` are parts of several and can't go past one together.
 * @param {Section} section @param {string} frame @param {string[]} ids */
export function rowPlaces(section, frame, ids) {
  if (!ids.length || section.layout.article !== true || articleFlow(section, frame, ids)) return null;
  const wide = groupsIn(section, 'wide');
  const across = wide?.map((group) => columnsOf(group).length) ?? [];
  if (!across.some((n) => n > 1) || across.some((n) => n > MOST)) return null;
  return frame === 'wide' ? wide : groupsIn(section, frame);
}
