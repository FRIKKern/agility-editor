// append-block: a seam 2 verb the element refuses. Barkpark's Patch (patch.ex; goldens/ops/append-block.json:
// { op, block }) appends to the document's top-level `blocks` and ignores any `section`, so the block lands after
// the section, not inside it. The element edits one section's blocks and cannot follow it there, and applying it to
// the section instead would leave host and element disagreeing. A host or gesture that wants a block at the end of
// a section sends insert-after the section's last block, which Patch finds anywhere in the tree.

import { checkTarget } from './insert-after.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ op: 'append-block', section?: string, block: Block }} AppendBlockOp */

/** Always refuses: see the note at the top. @param {Section} section @param {unknown} op @returns {never} */
export function applyAppendBlock(section, op) {
  checkTarget(section, op, 'append-block');
  throw new OpRefused('append-block', 'append-block adds to the document\'s top level, outside this section; '
    + 'send insert-after the section\'s last block instead');
}
