// A block without a place of its own on the phone is drawn after the others, one row each (canvasRows). Before it is
// moved there, it gets the place it is drawn at, and so do the others like it, or they would draw elsewhere. Then the
// move works on what the author sees. A block that has a place goes past them as before, and they get none.
import { runSteps } from '../ops/run-steps.js';
import { canvasRows, frameAt } from './frames.js';

/** @typedef {import('../model/types.js').Section} Section */

/** The steps that give every block its drawn place, or none: only on a phone page with places, where one of `ids` has
 * none. @param {Section} section @param {string} frame @param {string[]} ids @returns {any[]} */
function drawnPlaces(section, frame, ids) {
  const page = frame === 'compact' ? frameAt(section, frame) : null, places = page?.places;
  if (!places || ids.every((id) => Object.hasOwn(places, id))) return [];
  const { rows } = canvasRows(section, frame, page.cols);
  return section.blocks.flatMap(({ id }, i) => Object.hasOwn(places, id) ? []
    : [{ op: 'place', section: section.id, frame, id, area: [...rows[i].area] }]);
}

/** The page with those places. @param {Section} section @param {string} frame @param {string[]} ids */
export const placedAsDrawn = (section, frame, ids) => runSteps(section, drawnPlaces(section, frame, ids));

/** `ops`, planned on that page, for the page as it is: with those places first, but for blocks that move anyway.
 * @param {Section} section @param {string} frame @param {string[]} ids @param {any[]} ops */
export function withDrawnPlaces(section, frame, ids, ops) {
  if (!ops.length) return ops;
  const moved = new Set(ops.flatMap((op) => op.op === 'place' && op.frame === frame ? [op.id] : []));
  return [...drawnPlaces(section, frame, ids).filter(({ id }) => !moved.has(id)), ...ops];
}
