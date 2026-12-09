// remove-block: the seam 2 verb that takes one block out of a section, shaped as Barkpark's golden
// (goldens/ops/remove-block.json: { op, id }; a fence such as expectedVersion or ifRev passes through). A relation
// that still names the block is a seam 1 fault, so that remove is refused. A block that is not there is refused too
// (Barkpark treats it as a no-op), since a step must undo exactly. Its inverse is plain data: insert-after the block
// before it. Barkpark has no verb yet that puts a block first in a section or writes its places back with it
// (append-block goes to the document's top level, and Patch ignores keys it does not know), so a remove whose undo
// would need one is refused by a Patch host. The standalone draft saves its section directly, so it
// can use a host-local inverse that restores the block's index and places.

import { typeName } from '../model/block-type-name.js';
import { isPinned } from '../model/place.js';
import { checkTarget, refuseNewFaults } from './insert-after.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./insert-after.js').InsertAfterOp} InsertAfterOp */

/** @typedef {{ op: 'restore-removed-block', section: string, index: number,
 *   block: import('../model/types.js').Block, places: Record<string, import('../model/types.js').Place> }} RestoreOp */

export const ONLY_BLOCK = "This is the section's only block. Add another block before deleting it.";
export const BOUND_BLOCK = 'Unbind the block from its field before deleting it.';

/** @param {Section} section @param {unknown} op @param {boolean} [local] @param {boolean} [replaying]
 * @returns {{ section: Section, inverse: InsertAfterOp | RestoreOp }} */
export function applyRemoveBlock(section, op, local = false, replaying = false) {
  checkTarget(section, op, 'remove-block');
  const index = section.blocks.findIndex((b) => b?.id === op.id);
  if (typeof op.id !== 'string' || index < 0) throw new OpRefused('block', `${op.id} is not a block of this section`);
  const removed = section.blocks[index];
  if (!local && index === 0)
    throw new OpRefused('first', `${typeName(removed.type)} starts the section. Deleting it here would prevent Undo.`);
  if (section.blocks.length === 1) throw new OpRefused('only-block', ONLY_BLOCK);
  // Undo of an insertion can take back a block that arrived with its binding already set.
  if (!replaying && removed.binding != null) throw new OpRefused('binding', BOUND_BLOCK);
  const placed = Object.entries(section.layout?.frames ?? {})
    .filter(([, frame]) => isPinned(frame) && Object.hasOwn(frame.places, op.id));
  if (!local && placed.length) {
    throw new OpRefused('places', `${typeName(removed.type)} has a custom placement. Clear it before deleting.`);
  }
  const next = structuredClone(section);
  const [block] = next.blocks.splice(index, 1);
  if (local && (index === 0 || placed.length)) {
    const places = Object.fromEntries(placed.map(([name]) => {
      const frame = next.layout.frames[name];
      const place = frame.places[op.id];
      delete frame.places[op.id];
      return [name, place];
    }));
    return {
      section: refuseNewFaults(section, next, 'remove-block'),
      inverse: { op: 'restore-removed-block', section: section.id, index, block, places },
    };
  }
  return {
    section: refuseNewFaults(section, next, 'remove-block'),
    inverse: { op: 'insert-after', ...(op.section !== undefined && { section: op.section }),
      afterId: section.blocks[index - 1].id, block },
  };
}

/** @param {Section} section @param {RestoreOp} op */
export function restoreRemovedBlock(section, op) {
  checkTarget(section, op, 'restore-removed-block');
  const { index, block, places } = op;
  if (index > section.blocks.length || section.blocks.some(({ id }) => id === block.id))
    throw new OpRefused('block', 'The removed block no longer fits at its original position.');
  const next = structuredClone(section);
  next.blocks.splice(index, 0, structuredClone(block));
  for (const [name, place] of Object.entries(places)) {
    const frame = next.layout.frames[name];
    if (!isPinned(frame)) throw new OpRefused('places', 'The original frame no longer has editable places.');
    Object.defineProperty(frame.places, block.id, {
      value: structuredClone(place), enumerable: true, configurable: true, writable: true,
    });
  }
  return {
    section: refuseNewFaults(section, next, op.op),
    inverse: /** @type {const} */ ({ op: 'remove-block', section: section.id, id: block.id }),
  };
}
