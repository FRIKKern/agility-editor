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
// Both verbs read the section and the op once per call as own data (remove-block-read.js) and call no live built-in,
// so a getter, a proxy, a polluted prototype or a replaced built-in changes neither the result nor the refusal.

import { typeName } from '../model/block-type-name.js';
import { isPinned } from '../model/place.js';
import { opField, refuseNewFaults } from './insert-after.js';
import { applyOp } from './place.js';
import { isObject, own, put, readCall, refused, shown, spliced } from './remove-block-read.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./insert-after.js').InsertAfterOp} InsertAfterOp */

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {{ op: 'restore-removed-block', section: string, index: number,
 *   block: import('../model/types.js').Block, places: Record<string, import('../model/types.js').Place>,
 *   rows?: Record<string, Record<string, Area>> }} RestoreOp */

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, apply = REFLECT.apply, construct = REFLECT.construct;
const unset = REFLECT.deleteProperty, hasOwn = GLOBAL.Object.hasOwn, entriesOf = GLOBAL.Object.entries;
const keysOf = GLOBAL.Object.keys, isArray = GLOBAL.Array.isArray, isInteger = GLOBAL.Number.isInteger;
const clone = GLOBAL.structuredClone, TypeErrorCtor = GLOBAL.TypeError, RangeErrorCtor = GLOBAL.RangeError;
const max = GLOBAL.Math.max;

export const ONLY_BLOCK = "This is the page's only block. Add another block before deleting it.";
export const BOUND_BLOCK = 'Stop filling this block before deleting it.';

/** @param {Section} section @param {unknown} op @param {boolean} [local] @param {boolean} [replaying]
 * @returns {{ section: Section, inverse: InsertAfterOp | RestoreOp }} */
export function applyRemoveBlock(section, op, local = false, replaying = false) {
  const { s, o } = readCall(section, op, 'remove-block', false);
  const id = opField(o, 'id'), target = opField(o, 'section'), blocks = s.blocks;
  let index = -1;
  for (let i = 0; index < 0 && i < blocks.length; i++) {
    if ((isObject(blocks[i]) ? blocks[i].id : undefined) === id) index = i;
  }
  if (typeof id !== 'string' || index < 0) throw refused('block', `${shown(id)} is not a block of this section`);
  const removed = blocks[index];
  if (!local && index === 0)
    throw refused('first', `${typeName(removed.type)} starts the page. Deleting it here would prevent Undo.`);
  if (blocks.length === 1) throw refused('only-block', ONLY_BLOCK);
  // Undo of an insertion can take back a block that arrived with its binding already set.
  if (!replaying && removed.binding != null) throw refused('binding', BOUND_BLOCK);
  const frames = isObject(s.layout) ? s.layout.frames : undefined, all = entriesOf(isObject(frames) ? frames : {});
  /** @type {string[]} */ const placed = [];
  for (let i = 0; i < all.length; i++) {
    const frame = all[i][1];
    if (isPinned(frame) && apply(hasOwn, undefined, [frame.places, id])) put(placed, placed.length, all[i][0]);
  }
  if (!local && placed.length) {
    throw refused('places', `${typeName(removed.type)} has a custom placement. Clear it before deleting.`);
  }
  const base = clone(s), next = clone(s), block = own(next.blocks, index);
  put(next, 'blocks', spliced(next.blocks, index, 1, []));
  if (local && (index === 0 || placed.length)) {
    /** @type {Record<string, unknown>} */ const places = {}, rows = {};
    for (let i = 0; i < placed.length; i++) {
      const name = placed[i], held = own(own(own(own(next, 'layout'), 'frames'), name), 'places');
      put(places, name, own(held, id));
      apply(unset, undefined, [held, id]);
    }
    for (let i = 0; i < placed.length; i++) {
      const held = own(own(own(own(next, 'layout'), 'frames'), placed[i]), 'places');
      const moved = closeEmptyRows(/** @type {Record<string, Place>} */ (held));
      if (keysOf(moved).length) put(rows, placed[i], moved);
    }
    const inverse = /** @type {RestoreOp} */ (/** @type {unknown} */ (
      { op: 'restore-removed-block', section: s.id, index, block, places }));
    if (keysOf(rows).length) put(inverse, 'rows', rows);
    return { section: refuseNewFaults(base, next, 'remove-block'), inverse };
  }
  /** @type {Record<string, unknown>} */ const inverse = { op: 'insert-after' };
  if (target !== undefined) put(inverse, 'section', target);
  put(inverse, 'afterId', blocks[index - 1].id);
  put(inverse, 'block', block);
  return { section: refuseNewFaults(base, next, 'remove-block'), inverse: /** @type {InsertAfterOp} */ (inverse) };
}

/**
 * Moves every place up past the rows no place covers, in place, and returns the areas it changed as they were.
 * A place without a whole-number area leaves the frame as it is.
 * @param {Record<string, import('../model/types.js').Place>} places @returns {Record<string, Area>}
 */
export function closeEmptyRows(places) {
  const list = entriesOf(places);
  const covered = /** @type {Record<number, boolean>} */ (/** @type {unknown} */ ({ __proto__: null }));
  for (let i = 0; i < list.length; i++) {
    const place = list[i][1], area = place?.area;
    if (!apply(isArray, undefined, [area])) return {};
    for (let k = 0; k < area.length; k++)
      if (apply(hasOwn, undefined, [area, k]) && !apply(isInteger, undefined, [area[k]])) return {};
  }
  // Loops count by offset, not by row, so a row past 2^53 cannot stall them; a span over 2^32 - 1 throws as on main.
  /** @type {number[]} */ const rows = [];
  for (let i = 0; i < list.length; i++) {
    const area = list[i][1].area, r0 = area[0], span = max(0, area[2] - r0);
    if (span > 0xffffffff) throw construct(RangeErrorCtor, ['Invalid array length']);
    for (let k = 0; k < span; k++) {
      if (covered[r0 + k] !== true) put(rows, rows.length, r0 + k);
      covered[r0 + k] = true;
    }
  }
  /** @type {Record<string, Area>} */ const moved = {};
  for (let i = 0; i < list.length; i++) {
    const place = list[i][1], area = place.area, r0 = area[0];
    let up = max(0, r0 - 1);
    for (let k = 0; k < rows.length; k++) if (rows[k] >= 1 && rows[k] < r0) up--;
    if (!up) continue;
    put(moved, list[i][0], area);
    put(place, 'area', [r0 - up, area[1], area[2] - up, area[3]]);
  }
  return moved;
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
  const read = readCall(section, op, 'restore-removed-block', true), s = read.s, blocks = s.blocks;
  const o = /** @type {RestoreOp} */ (/** @type {unknown} */ (read.o));
  const index = opField(o, 'index'), block = opField(o, 'block'), places = opField(o, 'places');
  const given = opField(o, 'rows'), rows = given === undefined ? {} : given;
  let clash = index > blocks.length;
  for (let i = 0; !clash && i < blocks.length; i++) {
    const b = blocks[i];
    if (b == null) throw construct(TypeErrorCtor, [`Cannot destructure property 'id' of '${b}' as it is ${b}.`]);
    clash = (isObject(b) ? b.id : undefined) === block.id;
  }
  if (clash) throw refused('block', 'The removed block no longer fits at its original position.');
  const next = clone(s);
  put(next, 'blocks', spliced(next.blocks, index, 0, [clone(block)]));
  const frameOf = (/** @type {string} */ name) =>
    /** @type {{ places: Record<string, Place> }} */ (own(own(own(next, 'layout'), 'frames'), name));
  const named = entriesOf(rows);
  for (let i = 0; i < named.length; i++) {
    const frame = frameOf(named[i][0]), areas = entriesOf(named[i][1]);
    for (let k = 0; k < areas.length; k++) {
      const id = areas[k][0];
      if (!isPinned(frame) || !apply(hasOwn, undefined, [frame.places, id]))
        throw refused('places', 'The blocks below the removed one have moved since.');
      put(/** @type {Place} */ (own(own(frame, 'places'), id)), 'area', clone(areas[k][1]));
    }
  }
  const held = entriesOf(places);
  for (let i = 0; i < held.length; i++) {
    const frame = frameOf(held[i][0]);
    if (!isPinned(frame)) throw refused('places', 'The original frame no longer has editable places.');
    put(/** @type {object} */ (own(frame, 'places')), block.id, clone(held[i][1]));
  }
  return {
    section: refuseNewFaults(clone(s), next, 'restore-removed-block'),
    inverse: /** @type {const} */ ({ op: 'remove-block', section: s.id, id: block.id }),
  };
}
