// The last look at every move: on an article nothing is laid over a block it didn't cover before.
import { partName } from './article-said.js';
import { resolvePlaces } from './frames.js';
import { typeName } from '../model/block-type-name.js';
import { runSteps } from '../ops/run-steps.js';

/** @typedef {import('../model/types.js').Section} Section */

const meet = (/** @type {number[] | undefined} */ p, /** @type {number[] | undefined} */ q) =>
  !!p && !!q && p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3];

/** The other blocks one of `ids` lies on in `now` and did not lie on in `was`.
 * @param {Section} was @param {Section} now @param {string} frame @param {string[]} ids @returns {string[]} */
export function newlyCovered(was, now, frame, ids) {
  const before = resolvePlaces(was, frame), after = resolvePlaces(now, frame);
  return Object.keys(after).filter((other) => !ids.includes(other) && ids.some((id) =>
    meet(after[id]?.area, after[other]?.area) && !meet(before[id]?.area, before[other]?.area)));
}

/** Why a move is not made, and how that is shown: in little room without names.
 * @typedef {{ text: string, how: { short: string } }} Refusal */

/** Why a move that ends in `now` is not made, or null. A page that isn't stored as an article is free to overlap.
 * @param {Section} was with the blocks' words @param {Section} now @param {string} frame @param {string[]} ids
 * @param {import('../model/bound-display.js').FieldTitles} [fields] @returns {Refusal | null} */
export function refusal(was, now, frame, ids, fields) {
  const on = was.layout.article === true ? newlyCovered(was, now, frame, ids) : [];
  if (!on.length) return null;
  const few = on.length > 1 ? `${on.length} blocks` : typeName(was.blocks.find(({ id }) => id === on[0])?.type);
  return { text: `That would cover ${partName(was, on, fields)}.`, how: { short: `That would cover ${few}.` } };
}

/** Whether `ops` leave the first corner of every block where it is: they grow or shrink in place. Anything else is a
 * move, whatever keys or hand made it.
 * @param {Section} section @param {string} frame @param {any[]} ops */
function inPlace(section, frame, ops) {
  const places = resolvePlaces(section, frame);
  return ops.every(({ op, id, area }) => op === 'place' && area && places[id]?.area
    && area[0] === places[id].area[0] && area[1] === places[id].area[1]);
}

/** The same for steps that are not made yet; null too when there are none, and for a block that only grows in place.
 * @param {Section} section @param {any[]} ops @param {string} frame @param {string[]} ids
 * @param {import('../model/bound-display.js').FieldTitles} [fields] */
export const wouldCover = (section, ops, frame, ids, fields) =>
  inPlace(section, frame, ops) ? null : refusal(section, runSteps(section, ops), frame, ids, fields);
