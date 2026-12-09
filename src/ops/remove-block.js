// remove-block: the seam 2 verb that takes one block out of a section, shaped as Barkpark's golden
// (goldens/ops/remove-block.json: { op, id }; a fence such as expectedVersion or ifRev passes through). A relation
// that still names the block is a seam 1 fault, so that remove is refused. A block that is not there is refused too
// (Barkpark treats it as a no-op), since a step must undo exactly. Its inverse is plain data: insert-after the block
// before it. Barkpark has no verb yet that puts a block first in a section or writes its places back with it
// (append-block goes to the document's top level, and Patch ignores keys it does not know), so a remove whose undo
// would need one is refused: the first block of a section, and a block with a place in a pinned frame.

import { isPinned } from '../model/place.js';
import { checkTarget, refuseNewFaults } from './insert-after.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./insert-after.js').InsertAfterOp} InsertAfterOp */

/** @param {Section} section @param {unknown} op @returns {{ section: Section, inverse: InsertAfterOp }} */
export function applyRemoveBlock(section, op) {
  checkTarget(section, op, 'remove-block');
  const index = section.blocks.findIndex((b) => b?.id === op.id);
  if (typeof op.id !== 'string' || index < 0) throw new OpRefused('block', `${op.id} is not a block of this section`);
  if (index === 0)
    throw new OpRefused('first', `${op.id} is the section's first block, and nothing in Barkpark can put it back yet`);
  const placed = Object.entries(section.layout?.frames ?? {})
    .find(([, frame]) => isPinned(frame) && Object.hasOwn(frame.places, op.id));
  if (placed)
    throw new OpRefused('places', `${op.id} has a place in the pinned ${placed[0]} frame; take its places out first`);
  const next = structuredClone(section);
  const [block] = next.blocks.splice(index, 1);
  return {
    section: refuseNewFaults(section, next, 'remove-block'),
    inverse: { op: 'insert-after', ...(op.section !== undefined && { section: op.section }),
      afterId: section.blocks[index - 1].id, block },
  };
}
