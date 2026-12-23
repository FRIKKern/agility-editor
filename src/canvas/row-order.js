// The order of a page with columns (row-groups.js): how it is read, what the phone page does when that changes, and
// what a drop on free ground does to it.
import { ARTICLE_LEFT, ARTICLE_RIGHT } from '../model/article.js';
import { runSteps } from '../ops/run-steps.js';
import { hops } from './article-flow.js';
import { compactStack, stack } from './article-order.js';
import { frameAt } from './frames.js';
import { heldTogether, readCells, readRight } from './read-down.js';
import { groupsIn, holds, rowPlaces } from './row-groups.js';

/** @import { Section } from '../model/types.js' */
/** @import { FlowOp } from './article-flow.js' */
/** @import { Group } from './row-groups.js' */

const idsIn = (/** @type {Group[]} */ groups) => groups.flatMap(({ cells }) => cells.map(({ id }) => id));

/** The ids in the order the places are read: from the top down, and inside one as the document has them.
 * @param {string[]} order @param {Group[]} groups */
export const read = (order, groups) => groups.flatMap((group) =>
  idsIn([group]).sort((a, b) => order.indexOf(a) - order.indexOf(b)));

/** The phone page from now on has an order of its own. @param {Section} section @returns {FlowOp[]} */
export const ownOrder = (section) => section.layout.compactOrder === 'separate' ? []
  : [{ op: 'set-compact-order', section: section.id, order: 'separate' }];

/** The steps from the reading order to `wanted`, and what the phone page does then: it goes along when it follows.
 * Blocks that lie on each other never change order, as that would put another one on top: then nothing is reordered.
 * @param {Section} section @param {string[]} order @param {string[]} wanted */
export function readAs(section, order, wanted) {
  const at = new Map(wanted.map((id, i) => [id, i]));
  const turned = [...heldTogether(section)].some((each) => {
    const [a, b] = each.split('\0');
    return (order.indexOf(a) < order.indexOf(b)) !== (Number(at.get(a)) < Number(at.get(b)));
  });
  if (turned) return { moves: [], after: [] };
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

/** The ordinary width: the article's column on the wide page, all of it on the phone. @param {number} cols */
export const ordinary = (cols) => cols === 24 ? [ARTICLE_LEFT, ARTICLE_RIGHT] : [1, cols + 1];

/** A drop on free ground, with the ordinary width for each block that has left its row and now stands alone, as a key
 * gives it. @param {Section} section @param {{ ops: any[], page: Section }} plan @param {string} frame
 * @param {string[]} ids @returns {{ ops: any[], page: Section }} */
export function asALine(section, plan, frame, ids) {
  const was = plan.ops.length ? rowPlaces(section, frame, ids) : null, now = was && groupsIn(plan.page, frame);
  if (!was || !now) return plan;
  const beside = (/** @type {Group[]} */ groups, /** @type {string} */ id) =>
    groups.find((group) => holds(group, id)).cells.length > 1;
  const out = ids.filter((id) => beside(was, id) && !beside(now, id));
  const [left, right] = ordinary(frameAt(section, frame).cols);
  const ops = plan.ops.map((op) => op.op !== 'place' || !out.includes(op.id) ? op
    : { ...op, area: [op.area[0], left, op.area[2], right] });
  return { ops, page: runSteps(plan.page, ops.filter(({ id }) => out.includes(id))) };
}

/** `ops`, a drop of `ids` on free ground that gives the page `next`, with the reading order gone along, and the phone
 * page when it follows: a block below all others, or in an empty row, comes after the last place above it.
 * @param {Section} section @param {Section} next @param {string} frame @param {string[]} ids @param {any[]} ops
 * @returns {any[]} */
export function withOrder(section, next, frame, ids, ops) {
  // The drop may take the last two blocks beside each other apart: only the page before it has to have columns.
  const was = ops.length ? rowPlaces(section, frame, ids) : null, now = was && groupsIn(next, frame);
  if (!was || !now) return inOrder(section, next, frame, ids, ops);
  const order = section.blocks.map(({ id }) => id), wanted = read(order, now);
  if (read(order, was).join() === wanted.join()) return ops;
  if (frame !== 'wide') return [...ops, ...ownOrder(section)];
  if (read(order, was).join() !== order.join()) return inOrder(section, next, frame, ids, ops);
  const { moves, after } = readAs(section, order, wanted);
  return [...moves, ...ops, ...after];
}

/** The same where the columns are uneven, or were read in another order than they stand: each of `ids` that would be
 * read in another place than it now stands in is read there. The others keep their order.
 * @param {Section} section @param {Section} next @param {string} frame @param {string[]} ids @param {any[]} ops
 * @returns {any[]} */
export function inOrder(section, next, frame, ids, ops) {
  if (frame !== 'wide' || !ops.length) return ops;
  const was = readCells(next);
  if (!was) return ops;
  const held = heldTogether(section, next);
  const wanted = was.map(({ id }) => id).filter((id) => ids.includes(id))
    .reduce((cells, id) => readRight(cells, id, held), was);
  if (wanted === was) return ops;
  const { moves, after } = readAs(section, section.blocks.map(({ id }) => id), wanted.map(({ id }) => id));
  return [...moves, ...ops, ...after];
}
