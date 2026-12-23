// Whether the chosen blocks are as high or as low on the page as they go, for Move up and Move down. The step itself is
// Alt and the arrow's (../element/article-keys.js): in the order of the page, or a row on the grid of a free page.
import { groupPlaceOps } from '../core/keys/group-lift.js';
import { placeOpFor } from '../core/keys/lift.js';
import { closeGestureRows } from '../ops/close-rows.js';
import { applyOp } from '../ops/place.js';
import { articleFlow, stepArticle } from './article-flow.js';
import { resolvePlaces } from './grid.js';
import { stepRows } from './row-flow.js';
import { rowFlow } from './row-groups.js';

/** @param {import('../model/types.js').Section | null | undefined} page @param {string} frame @param {string[]} ids
 * @param {-1 | 1} step up or down @returns {boolean} */
export function atEdge(page, frame, ids, step) {
  if (!page || !ids.length) return false;
  if (articleFlow(page, frame, /** @type {any} */ (ids)) || rowFlow(page, frame, ids)) {
    return !(stepRows(page, ids, step, frame)?.ops ?? stepArticle(page, ids, step, frame)).length;
  }
  const key = /** @type {any} */ ({ key: step < 0 ? 'ArrowUp' : 'ArrowDown' });
  const one = ids.length > 1 ? null : placeOpFor(page, { frame, id: ids[0] }, key, resolvePlaces);
  const ops = stepRows(page, ids, step, frame, false)?.ops ?? (ids.length > 1
    ? groupPlaceOps(page, { frame, ids }, key, resolvePlaces) : one ? [one] : []);
  if (!ops.length) return true;
  // The rows it leaves empty close under it, and it may be back where it was.
  const places = (/** @type {typeof page} */ section) => JSON.stringify(resolvePlaces(section, frame));
  try {
    return places(closeGestureRows(page, /** @type {any} */ (ops))
      .reduce((next, op) => applyOp(next, op).section, page)) === places(page);
  } catch { return false; }
}
