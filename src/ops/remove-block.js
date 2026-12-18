// remove-block: the seam 2 verb that takes one block out of a section, shaped as Barkpark's golden
// (goldens/ops/remove-block.json: { op, id }; a fence such as expectedVersion or ifRev passes through). A relation
// that still names the block is a seam 1 fault, so that remove is refused. A block that is not there is refused too
// (Barkpark treats it as a no-op), since a step must undo exactly. Its inverse is plain data: insert-after the block
// before it. Barkpark has no verb yet that puts a block first in a section or writes its places back with it
// (append-block goes to the document's top level, and Patch ignores keys it does not know), so a remove whose undo
// would need one is refused by a Patch host. The standalone draft saves its section directly, so it
// can use a host-local inverse that restores the block's index and places.
// /live sizes rows to their content, so a row no block covers is not there for readers. A local remove therefore
// closes the rows it leaves empty in each frame it held a place in: later blocks move up by whole rows and keep
// their columns, so side-by-side blocks stay side by side. The inverse holds the old rows, so Undo is exact.
// A move or resize closes the rows it leaves the same way (closeGestureRows), unless that would undo the move.

import { typeName } from '../model/block-type-name.js';
import { isPinned, putPlace } from '../model/place.js';
import { checkTarget, opField, refuseNewFaults } from './insert-after.js';
import { applyOp, OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./insert-after.js').InsertAfterOp} InsertAfterOp */

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {{ op: 'restore-removed-block', section: string, index: number,
 *   block: import('../model/types.js').Block, places: Record<string, import('../model/types.js').Place>,
 *   rows?: Record<string, Record<string, Area>> }} RestoreOp */

export const ONLY_BLOCK = "This is the page's only block. Add another block before deleting it.";
export const BOUND_BLOCK = 'Stop filling this block before deleting it.';

/** @param {Section} section @param {unknown} op @param {boolean} [local] @param {boolean} [replaying]
 * @returns {{ section: Section, inverse: InsertAfterOp | RestoreOp }} */
export function applyRemoveBlock(section, op, local = false, replaying = false) {
  checkTarget(section, op, 'remove-block');
  const id = opField(op, 'id'), target = opField(op, 'section');
  const index = section.blocks.findIndex((b) => b?.id === id);
  if (typeof id !== 'string' || index < 0) throw new OpRefused('block', `${id} is not a block of this section`);
  const removed = section.blocks[index];
  if (!local && index === 0)
    throw new OpRefused('first', `${typeName(removed.type)} starts the page. Deleting it here would prevent Undo.`);
  if (section.blocks.length === 1) throw new OpRefused('only-block', ONLY_BLOCK);
  // Undo of an insertion can take back a block that arrived with its binding already set.
  if (!replaying && removed.binding != null) throw new OpRefused('binding', BOUND_BLOCK);
  const placed = Object.entries(section.layout?.frames ?? {})
    .filter(([, frame]) => isPinned(frame) && Object.hasOwn(frame.places, id));
  if (!local && placed.length) {
    throw new OpRefused('places', `${typeName(removed.type)} has a custom placement. Clear it before deleting.`);
  }
  const next = structuredClone(section);
  const [block] = next.blocks.splice(index, 1);
  if (local && (index === 0 || placed.length)) {
    const places = Object.fromEntries(placed.map(([name]) => {
      const frame = next.layout.frames[name];
      const place = frame.places[id];
      delete frame.places[id];
      return [name, place];
    }));
    const rows = Object.fromEntries(placed.map(([name]) => [name, closeEmptyRows(next.layout.frames[name].places)])
      .filter(([, moved]) => Object.keys(moved).length));
    return {
      section: refuseNewFaults(section, next, 'remove-block'),
      inverse: { op: 'restore-removed-block', section: section.id, index, block, places,
        ...(Object.keys(rows).length && { rows }) },
    };
  }
  return {
    section: refuseNewFaults(section, next, 'remove-block'),
    inverse: { op: 'insert-after', ...(target !== undefined && { section: target }),
      afterId: section.blocks[index - 1].id, block },
  };
}

/**
 * Moves every place up past the rows no place covers, in place, and returns the areas it changed as they were.
 * A place without a whole-number area leaves the frame as it is.
 * @param {Record<string, import('../model/types.js').Place>} places @returns {Record<string, Area>}
 */
export function closeEmptyRows(places) {
  const list = Object.entries(places);
  if (!list.every(([, p]) => Array.isArray(p?.area) && p.area.every(Number.isInteger))) return {};
  const covered = new Set(list.flatMap(([, { area: [r0, , r1] }]) =>
    Array.from({ length: Math.max(0, r1 - r0) }, (_, k) => r0 + k)));
  const moved = [];
  for (const [id, place] of list) {
    const [r0, c0, r1, c1] = place.area;
    let up = 0;
    for (let row = 1; row < r0; row++) if (!covered.has(row)) up++;
    if (!up) continue;
    moved.push([id, place.area]);
    place.area = [r0 - up, c0, r1 - up, c1];
  }
  return Object.fromEntries(moved);
}

const meets = (/** @type {number[]} */ a, /** @type {number[]} */ b) =>
  a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/**
 * Plans the final places for a move or resize in one frame. Close rows after every member lands so the
 * preview can use the original grid. The resulting place ops share one revision and one undo step.
 * The rows stay open while closing them would carry a block the gesture moved back up as it sits on another block:
 * Alt+Down on the top block then lands it a row down, over the block below and said so, not back in row 1 with that
 * block slid up under it. Once the block lands clear, the rows it left close as before.
 * They also stay open while closing them would carry a moved block that passes no other block, and blocks the gesture
 * left alone with it: Alt+Down on a block with another below it in other columns moved that block up, not the chosen
 * one down. Once the moved block is wholly below a block it was not below before, the rows close as before. A block
 * the close carries alone (Alt+Down on the bottom block) goes back, and nothing moves.
 * @param {Section} base @param {import('./place.js').PlaceOp[]} ops
 */
export function closeGestureRows(base, ops) {
  const { frame } = ops[0];
  const before = /** @type {Record<string, import('../model/types.js').Place>} */ (base.layout.frames[frame]?.places
    ?? ops[0].derived ?? {});
  const next = ops.reduce((section, op) => applyOp(section, op).section, base);
  const { places } = next.layout.frames[frame];
  const moved = closeEmptyRows(places), own = new Set(ops.map(({ id }) => id));
  const sits = (/** @type {string} */ id) => Object.entries(places)
    .some(([other, { area }]) => !own.has(other) && meets(places[id].area, area));
  const top = (/** @type {string} */ id) => before[id]?.area?.[0] ?? Infinity;
  const passes = (/** @type {string} */ id) => Object.entries(before)
    .some(([other, { area }]) => !own.has(other) && top(id) < area[2] && area[2] <= moved[id][0]);
  const slides = (/** @type {string} */ id) => !passes(id) && Object.keys(moved).some((other) => !own.has(other));
  if ([...own].some((id) => Object.hasOwn(moved, id) && (sits(id) || slides(id)))) return ops;
  const planned = ops.map((op) => {
    if (!Object.hasOwn(moved, op.id)) return op;
    delete moved[op.id];
    return { ...op, area: places[op.id].area };
  });
  for (const id of Object.keys(moved)) planned.push({ op: 'place', frame, id, area: places[id].area });
  return planned;
}

/** @param {Section} section @param {RestoreOp} op */
export function restoreRemovedBlock(section, op) {
  checkTarget(section, op, 'restore-removed-block');
  const index = opField(op, 'index'), block = opField(op, 'block'), places = opField(op, 'places');
  const given = opField(op, 'rows'), rows = given === undefined ? {} : given;
  if (index > section.blocks.length || section.blocks.some(({ id }) => id === block.id))
    throw new OpRefused('block', 'The removed block no longer fits at its original position.');
  const next = structuredClone(section);
  next.blocks.splice(index, 0, structuredClone(block));
  for (const [name, areas] of Object.entries(rows)) {
    const frame = next.layout.frames[name];
    for (const [id, area] of Object.entries(areas)) {
      if (!isPinned(frame) || !Object.hasOwn(frame.places, id))
        throw new OpRefused('places', 'The blocks below the removed one have moved since.');
      frame.places[id].area = structuredClone(area);
    }
  }
  for (const [name, place] of Object.entries(places)) {
    const frame = next.layout.frames[name];
    if (!isPinned(frame)) throw new OpRefused('places', 'The original frame no longer has editable places.');
    putPlace(frame.places, block.id, structuredClone(place));
  }
  return {
    section: refuseNewFaults(section, next, op.op),
    inverse: /** @type {const} */ ({ op: 'remove-block', section: section.id, id: block.id }),
  };
}
