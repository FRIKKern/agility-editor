// Whether the chosen blocks are as high or as low on the page as they go (../element/alt-move.js makes the step).
import { stepArticle } from './article-flow.js';
import { stepRows } from './row-flow.js';

/** @param {import('../model/types.js').Section | null | undefined} page @param {string} frame @param {string[]} ids
 * @param {-1 | 1} step up or down */
export const atEdge = (page, frame, ids, step) => Boolean(page && ids.length
  && !(stepRows(page, ids, step, frame)?.ops ?? stepArticle(page, ids, step, frame)).length);
