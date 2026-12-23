// Moving a block on a page with things side by side (row-groups.js). A block outside a row goes past all of it, never
// on top. A block inside changes place with the one above or below it in its own column. With nothing there it leaves,
// to a line of its own, and a column it leaves empty closes. The phone page has no rows: a block goes past the next one
// there, and the wide page stays.
import { ARTICLE_LEFT, ARTICLE_RIGHT } from '../model/article.js';
import { hops } from './article-flow.js';
import { compactStack, stack } from './article-order.js';
import { frameAt } from './frames.js';
import { columnsOf, groupsIn, holds, rowFlow, rowPlaces, sameColumn } from './row-groups.js';

/** @import { Area, Section } from '../model/types.js' */
/** @import { FlowOp } from './article-flow.js' */
/** @import { Cell, Group } from './row-groups.js' */
/** @typedef {{ ops: FlowOp[], left?: number }} Step `left`: the block went out of its row, and now stands above (-1) or
 * below (1) it */

/** The groups one below the other, each with its own height, and the air each place had above it. A new line
 * takes none.
 * @param {Group[]} was @param {Group[]} next @returns {Cell[]} */
function laid(was, next) {
  let row = was[0].top;
  return next.flatMap(({ cells, top, bottom, air }, i) => {
    row += i ? (next.length === was.length ? was[i].air : air) : 0;
    const by = row - top;
    row += bottom - top;
    return cells.map(({ id, area: [r0, c0, r1, c1] }) => (
      { id, area: /** @type {Area} */ ([r0 + by, c0, r1 + by, c1]) }));
  });
}

const idsIn = (/** @type {Group[]} */ groups) => groups.flatMap(({ cells }) => cells.map(({ id }) => id));

/** The ids in the order the places are read: from the top down, and inside one as the document has them.
 * @param {string[]} order @param {Group[]} groups */
const read = (order, groups) => groups.flatMap((group) =>
  idsIn([group]).sort((a, b) => order.indexOf(a) - order.indexOf(b)));

/** The phone page from now on has an order of its own. @param {Section} section @returns {FlowOp[]} */
const ownOrder = (section) => section.layout.compactOrder === 'separate' ? []
  : [{ op: 'set-compact-order', section: section.id, order: 'separate' }];

/** The steps from the reading order to `wanted`, and what the phone page does then: it goes along when it follows.
 * @param {Section} section @param {string[]} order @param {string[]} wanted */
function readAs(section, order, wanted) {
  const front = hops(order, wanted, true), back = hops(order, wanted, false);
  const moves = (front.length <= back.length ? front : back).map(({ id, to }) => (
    { op: /** @type {const} */ ('move-block'), section: section.id, id, to }));
  const phone = compactStack(section);
  if (phone?.order === 'separate') return { moves, after: ownOrder(section) };
  const { places } = section.layout.frames.compact ?? {};
  const kept = phone?.follows && moves.length ? wanted.filter((id) => Object.hasOwn(places, id)) : [];
  const slots = kept.length ? phone.slots.filter(([id]) => kept.includes(id)) : [];
  return { moves, after: /** @type {FlowOp[]} */ (kept.length ? stack(section, 'compact', slots, kept) : []) };
}

/** The steps from the page as it is to `next`. The reading order goes along on the wide page, and the phone page with
 * it when it follows, unless the host can't take a new order or the two already differ. The phone page moves alone.
 * @param {Section} section @param {string} frame @param {Group[]} was @param {Group[]} next @param {boolean} reorder
 * @param {[string, string]} [exchanged] two blocks that change place inside a row @returns {FlowOp[]} */
function opsTo(section, frame, was, next, reorder, exchanged) {
  const now = new Map(was.flatMap(({ cells }) => cells.map(({ id, area }) => [id, area])));
  /** @type {any[]} */ const ops = laid(was, next).filter(({ id, area }) => `${area}` !== `${now.get(id)}`)
    .map(({ id, area }) => ({ op: 'place', section: section.id, frame, id, area }));
  if (!ops.length) return [];
  if (!frameAt(section, frame).places) {
    ops[0].derived = Object.fromEntries([...now].map(([id, area]) => [id, { area }]));
  }
  if (!reorder) return ops;
  if (frame !== 'wide') return [...ops, ...ownOrder(section)];
  const order = section.blocks.map(({ id }) => id);
  if (read(order, was).join() !== order.join()) return ops;
  const other = (/** @type {string} */ id) => id === exchanged?.[0] ? exchanged[1] : id === exchanged?.[1]
    ? exchanged[0] : id;
  const { moves, after } = readAs(section, order, exchanged ? order.map(other) : read(order, next));
  return [...moves, ...ops, ...after];
}

/** `ops`, a drop of `ids` on free ground that gives the page `next`, with the reading order gone along, and the phone
 * page when it follows: a block below all others, or in an empty row, comes after the last place above it.
 * @param {Section} section @param {Section} next @param {string} frame @param {string[]} ids @param {any[]} ops
 * @returns {any[]} */
export function withOrder(section, next, frame, ids, ops) {
  // The drop may take the last two blocks beside each other apart: only the page before it has to have columns.
  const was = ops.length ? rowPlaces(section, frame, ids) : null, now = was && groupsIn(next, frame);
  if (!was || !now) return ops;
  const order = section.blocks.map(({ id }) => id), wanted = read(order, now);
  if (read(order, was).join() === wanted.join()) return ops;
  if (frame !== 'wide') return [...ops, ...ownOrder(section)];
  if (read(order, was).join() !== order.join()) return ops;
  const { moves, after } = readAs(section, order, wanted);
  return [...moves, ...ops, ...after];
}

/** Two blocks of a row change place. @param {Group[]} groups @param {Cell} a @param {Cell} b */
const exchange = (groups, a, b) => groups.map((group) => ({ ...group, cells: group.cells.map((cell) =>
  cell === a ? { id: a.id, area: b.area } : cell === b ? { id: b.id, area: a.area } : cell) }));

/** What a row is once `cell` has left it. A column it leaves empty closes: the others share the width, and one that
 * stands alone gets the ordinary one. @param {Group} group @param {Cell} cell @param {Area} line @returns {Group} */
function without(group, cell, line) {
  const rest = group.cells.filter((each) => each !== cell), was = columnsOf(group);
  const columns = columnsOf({ ...group, cells: rest }), left = was[0][0], width = was[was.length - 1][1] - left;
  const edge = (/** @type {number} */ i) => left + Math.round(width * i / columns.length);
  const filled = (/** @type {number} */ row) => rest.some(({ area }) => area[0] <= row && row < area[2]);
  const up = (/** @type {number} */ to) => {
    let empty = 0;
    for (let row = group.top; row < to; row += 1) if (!filled(row)) empty += 1;
    return to - empty;
  };
  const cells = rest.map(({ id, area: [top, from, bottom, to] }) => {
    const at = columns.findIndex(([start]) => start === from);
    const [l, r] = columns.length === was.length ? [from, to] : columns.length === 1 ? [line[1], line[3]]
      : [edge(at), edge(at + 1)];
    return { id, area: /** @type {Area} */ ([up(top), l, up(bottom), r]) };
  });
  return { ...group, cells, bottom: up(group.bottom) };
}

/** `cell` out of its row, on a line of its own with the ordinary width, `after` or before the place `at`.
 * @param {Section} section @param {string} frame @param {Group[]} groups @param {Cell} cell @param {Group} at
 * @param {boolean} after */
function leave(section, frame, groups, cell, at, after) {
  const { cols } = frameAt(section, frame), height = cell.area[2] - cell.area[0];
  const line = /** @type {Area} */ (cols === 24 ? [0, ARTICLE_LEFT, height, ARTICLE_RIGHT] : [0, 1, height, cols + 1]);
  const alone = { cells: [{ id: cell.id, area: line }], top: 0, bottom: height, air: after ? 0 : at.air };
  return groups.flatMap((group) => {
    const stays = holds(group, cell.id) ? without(group, cell, line) : group;
    return group !== at ? [stays] : after ? [stays, alone] : [alone, { ...stays, air: 0 }];
  });
}

/** Moves `ids` past one place, up (-1) or down (1), or null where this rule has no say. No ops: they are first or last.
 * @param {Section} section @param {string[]} ids @param {number} step @param {string} frame @param {boolean} [reorder]
 * whether the host takes a new reading order @returns {Step | null} */
export function stepRows(section, ids, step, frame, reorder = true) {
  const groups = rowFlow(section, frame, ids);
  if (!groups) return null;
  const at = groups.find((group) => holds(group, ids[0]));
  if (ids.length === 1 && at.cells.length > 1) {
    const cell = at.cells.find(({ id }) => id === ids[0]);
    const column = at.cells.filter(({ area }) => sameColumn(area, cell.area));
    const mate = column[column.indexOf(cell) + step];
    return mate
      ? { ops: opsTo(section, frame, groups, exchange(groups, cell, mate), reorder, [cell.id, mate.id]) }
      : { ops: opsTo(section, frame, groups, leave(section, frame, groups, cell, at, step > 0), reorder), left: step };
  }
  const next = [...groups], last = next.length - 1;
  const mine = (/** @type {Group} */ group) => ids.includes(group.cells[0].id);
  if (mine(next[step < 0 ? 0 : last])) return { ops: [] };
  for (let i = step < 0 ? 1 : last - 1; i >= 0 && i <= last; i -= step) {
    if (mine(next[i])) [next[i], next[i + step]] = [next[i + step], next[i]];
  }
  return { ops: opsTo(section, frame, groups, next, reorder) };
}

/** What a drop on `target` does when it would cover another block: it goes past the place there, above it when it is
 * held over its upper half. Null when it covers nothing, or where this rule has no say. Chosen blocks with others
 * between them keep their distance, and are not moved together.
 * @param {Section} section @param {string[]} ids @param {Area} target @param {number} top the row line its top edge is
 * held at, with the part of a row @param {string} frame @param {boolean} [reorder] @returns {Step | null} */
export function dropRows(section, ids, target, top, frame, reorder = true) {
  const groups = rowFlow(section, frame, ids), others = groups?.flatMap(({ cells }) => cells)
    .filter(({ id }) => !ids.includes(id));
  const under = others?.find(({ area }) => area[0] < target[2] && target[0] < area[2]
    && area[1] < target[3] && target[1] < area[3]);
  if (!under) return null;
  const at = groups.find((group) => holds(group, under.id)), own = groups.find((group) => holds(group, ids[0]));
  const after = top >= (at.top + at.bottom) / 2, cell = own.cells.find(({ id }) => id === ids[0]);
  if (ids.length === 1 && own.cells.length > 1) {
    return at === own
      ? { ops: opsTo(section, frame, groups, exchange(groups, cell, under), reorder, [cell.id, under.id]) }
      : { ops: opsTo(section, frame, groups, leave(section, frame, groups, cell, at, after), reorder),
        left: groups.indexOf(at) < groups.indexOf(own) ? -1 : 1 };
  }
  const mine = groups.filter((group) => ids.includes(group.cells[0].id));
  if (groups.indexOf(mine[mine.length - 1]) - groups.indexOf(mine[0]) >= mine.length) return null;
  const next = groups.filter((group) => !mine.includes(group));
  next.splice(next.indexOf(at) + Number(after), 0, ...mine);
  return { ops: opsTo(section, frame, groups, next, reorder) };
}
