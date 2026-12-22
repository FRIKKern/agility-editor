// The last look at every move: on an article nothing is laid over a block it didn't cover before.
import { partName } from './article-said.js';
import { resolvePlaces } from './frames.js';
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

/** Why a move that ends in `now` is not made, or ''. A page that isn't stored as an article is free to overlap.
 * @param {Section} was with the blocks' words @param {Section} now @param {string} frame @param {string[]} ids
 * @param {import('../model/bound-display.js').FieldTitles} [fields] */
export function refusal(was, now, frame, ids, fields) {
  if (was.layout.article !== true) return '';
  const on = newlyCovered(was, now, frame, ids);
  return on.length ? `That would cover ${partName(was, on, fields)}.` : '';
}

/** The same for steps that are not made yet; '' too when there are none.
 * @param {Section} section @param {any[]} ops @param {string} frame @param {string[]} ids
 * @param {import('../model/bound-display.js').FieldTitles} [fields] */
export const wouldCover = (section, ops, frame, ids, fields) =>
  ops.length ? refusal(section, runSteps(section, ops), frame, ids, fields) : '';

/** Whether `ops` give a block another size: a lifted one that is made larger may cover others, as it may otherwise.
 * @param {Section} section @param {string} frame @param {import('../ops/place.js').PlaceOp[]} ops */
export function resized(section, frame, ops) {
  const places = resolvePlaces(section, frame);
  const size = (/** @type {number[]} */ [top, left, bottom, right]) => `${bottom - top} ${right - left}`;
  return ops.some(({ id, area }) => size(area) !== size(places[id].area));
}
