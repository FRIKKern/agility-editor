// What one press of Alt and an arrow does with the chosen blocks: the steps, or why there are none.
import { stepArticle } from '../canvas/article-flow.js';
import { partStuck } from '../canvas/article-said.js';
import { wouldCover } from '../canvas/covered.js';
import { stepRows } from '../canvas/row-flow.js';
import { moveByKey } from './keyboard.js';
import { stuckSaid, stuckShort } from './move-said.js';

/** Up and down go in the order of the page: past a whole row, or past the next block of one column. Sideways goes on
 * the grid.
 * @param {import('../model/types.js').Section} page @param {string} frame @param {string[]} ids @param {string} key
 * @param {import('../model/bound-display.js').FieldTitles} [fields]
 * @returns {{ ops: import('../canvas/article-flow.js').FlowOp[], step: number, grid?: boolean, left?: number,
 *   why?: string, how?: import('../chrome/said-fit.js').Fewer }} `step`: up (-1), down (1) or sideways (0). `grid`: a
 * page with columns; `left`: the block leaves its row, up or down. `why`: it is not made, and `how` that is shown */
export function altMove(page, frame, ids, key, fields) {
  const step = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
  const row = step ? stepRows(page, ids, step, frame) : null;
  const ops = row?.ops ?? (step ? stepArticle(page, ids, step, frame)
    : moveByKey(page, frame, ids, { key }, fields).ops);
  const over = wouldCover(page, ops, frame, ids, fields);
  if (over) return { ops: [], step, why: over.text, how: over.how };
  if (ops.length) return { ops, step, grid: Boolean(row), left: row?.left };
  return step ? { ops, step, why: partStuck(page, ids, step, frame, fields),
    how: { short: `Already at the ${step < 0 ? 'top' : 'bottom'}.` } }
    : { ops, step, why: stuckSaid(page, ids, { key }, fields), how: stuckShort(ids, { key }) };
}

/** One step up (-1) or down (1) with a press, for an author who can't drag or has no Alt key: just as Alt and the arrow
 * do it, said and saved the same way, and one Undo for each press.
 * @param {{ handleKey: (key: any) => unknown, releaseKey: (key: any) => void }} ctrl @param {-1 | 1} step */
export function moveStep(ctrl, step) {
  ctrl.handleKey({ key: step < 0 ? 'ArrowUp' : 'ArrowDown', altKey: true });
  ctrl.releaseKey({ key: 'Alt', altKey: false });
}
