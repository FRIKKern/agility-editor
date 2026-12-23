// The page once several steps of different kinds are made, one after the other, as the editor stores them. A drag asks
// for it on every frame, so steps of one kind go together: one copy of the page and one check, not one for each.
import { applyInsertAfter } from './insert-after.js';
import { applyMoveBlock } from './move-block.js';
import { applyOps } from './place.js';

/** @typedef {import('../model/types.js').Section} Section */

/** The page with all of `ops` made, each a move in the reading order. The last one checks the page they give.
 * @param {Section} page @param {any[]} ops */
function moved(page, ops) {
  const blocks = [...page.blocks], last = ops[ops.length - 1];
  for (const { id, to } of ops.slice(0, -1)) {
    const [block] = blocks.splice(blocks.findIndex((each) => each.id === id), 1);
    blocks.splice(to, 0, block);
  }
  return applyMoveBlock({ ...page, blocks }, last).section;
}

const kind = (/** @type {{ op: string }} */ { op }) => op === 'insert-after' || op === 'move-block' ? op : 'arrange';

/** @param {Section} section @param {any[]} ops @returns {Section} */
export function runSteps(section, ops) {
  let page = section;
  for (let i = 0; i < ops.length;) {
    const from = i, now = kind(ops[i]);
    while (i < ops.length && kind(ops[i]) === now) i += 1;
    const run = ops.slice(from, i);
    page = now === 'move-block' ? moved(page, run) : now === 'arrange' ? applyOps(page, run).section
      : run.reduce((each, op) => applyInsertAfter(each, op).section, page);
  }
  return page;
}
