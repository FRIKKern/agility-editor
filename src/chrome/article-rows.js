// Where "+ Block" puts a layout's parts in an article (palette-insertion.js). Parts that stand below each other get a
// row each, as wide as the text. Parts that stand beside each other keep their rows in two or three equal columns: two
// fill the text's width, and three go one step past it on each side, so each still has 314 px at 1440 px.
import { ARTICLE_LEFT, ARTICLE_RIGHT } from '../model/article.js';

/** @typedef {import('../model/types.js').Area} Area */
/** The first grid line and the width of each column. @type {Record<number, [number, number]>} */
const COLUMNS = { 2: [ARTICLE_LEFT, 8], 3: [ARTICLE_LEFT - 1, 6] };

/** @param {Area[]} areas as planned, in reading order @param {number} cols the frame's @returns {Area[]} from row 1 */
export function articleRows(areas, cols) {
  const beside = areas.some(([top, , bottom], i) => areas.some(([other, , end], j) => i !== j && top < end
    && other < bottom));
  const lefts = [...new Set(areas.map(([, left]) => left))].sort((a, b) => a - b);
  const found = cols === 24 && beside ? COLUMNS[lefts.length] : undefined;
  if (!found) {
    const [start, end] = cols === 24 ? [ARTICLE_LEFT, ARTICLE_RIGHT] : [1, cols + 1];
    return areas.map((_, i) => [i + 1, start, i + 2, end]);
  }
  const [start, span] = found, first = Math.min(...areas.map(([top]) => top)) - 1;
  return areas.map(([top, left, bottom]) => {
    const from = start + span * lefts.indexOf(left);
    return [top - first, from, bottom - first, from + span];
  });
}
