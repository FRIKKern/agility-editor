// What a drag stores when it ends: what the author last saw, not what the last pointer would ask for.
import { dropDragOps, DRAG_COPY_LABEL } from '../core/gesture/drag.js';
import { stepName } from '../model/block-said.js';
import { reorderArticle } from './article-flow.js';
import { partName } from './article-said.js';

export { MOTION } from './motion.js';

/** Whether letting go now would change nothing on the grid. @param {import('./pointer.js').Press} active */
export const staysPut = ({ context: { section }, state }) =>
  !dropDragOps(section, /** @type {any} */ (state)).length;

/** Whether the hand is in the window. A block let go outside it goes home, as after Escape.
 * @param {import('./pointer.js').Press} active */
export function inWindow({ block, at: { clientX: x, clientY: y } }) {
  const { innerWidth = Infinity, innerHeight = Infinity } = block.ownerDocument.defaultView ?? {};
  return x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight;
}

/** @param {import('./pointer.js').Press} active @param {import('./pointer.js').Commit} commit */
export function storeDrop({ blockId, context: { section, fields, ids, frame }, state, proposal, slot }, commit) {
  if (!state) return;
  if (slot) {
    const ops = reorderArticle(section, ids, slot.index, frame, blockId);
    if (ops.length) commit(ops, `Moved ${partName(section, ids, fields)}`);
    return;
  }
  // Nothing is stored: only why.
  if (proposal?.why) { commit([], proposal.why.text, { how: proposal.why.how }); return; }
  const resize = 'dir' in state, planned = proposal && !proposal.refused ? proposal : undefined;
  const ops = proposal?.ops ?? /** @type {any[]} */ (dropDragOps(section, /** @type {any} */ (state)));
  if (!ops.length) return;
  if (!resize && state.copy) {
    const copies = ops.filter(({ op }) => op === 'insert-after').length;
    commit(ops, copies > 1 ? `Duplicated ${copies} blocks by dragging` : DRAG_COPY_LABEL, planned);
  } else if ('members' in state) commit(ops, 'Moved selected blocks', planned);
  else {
    const name = stepName(section.blocks.find((item) => item.id === blockId), undefined, fields);
    commit(ops.length > 1 ? ops : ops[0], `${resize ? 'Resized' : 'Moved'} ${name}`, planned);
  }
}
