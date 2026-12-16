// Shared by the canvas and gesture replay. Alt is sampled at press, Shift on each move.
import { frameAt } from '../../model/place.js';
import { dropCopies } from './drag-copy.js';
import { startMove, updateMove, endMove } from './move.js';
import { startGroupMove, updateGroupMove, dropGroupOps } from './group-move.js';

export { DRAG_COPY_LABEL } from './drag-copy.js';

/** @typedef {import('../../model/types.js').Section} Section */
/** @typedef {import('../../model/types.js').Place} Place */
/** @typedef {import('../../ops/place.js').PlaceOp} PlaceOp */
/** @typedef {import('../../ops/insert-after.js').InsertAfterOp | PlaceOp} DragOp */
/** @typedef {import('./move.js').Pointer & { alt?: boolean }} Pointer */
/** @typedef {NonNullable<ReturnType<typeof startDrag>>} Drag */

/**
 * @param {Section} section @param {string} frame @param {string[]} ids @param {Pointer} point
 * @param {import('../../geometry/snapshot.js').Snapshot} grid @param {{ derived?: Record<string, Place> }} [options]
 */
export function startDrag(section, frame, ids, point, grid, options = {}) {
  const state = ids.length === 1 ? startMove(section, frame, ids[0], point, grid, options)
    : startGroupMove(section, frame, ids, point, grid, options);
  return state && { ...state, copy: !!point.alt };
}

/** @param {Drag} state @param {Pointer} point @returns {Drag} */
export function updateDrag(state, point) {
  const next = 'members' in state ? updateGroupMove(state, point) : updateMove(state, point);
  return { ...next, copy: state.copy };
}

/** @param {Section} section @param {Drag} state @returns {DragOp[]} */
export function dropDragOps(section, state) {
  const moves = 'members' in state ? dropGroupOps(state) : [endMove(state)].filter(Boolean);
  if (!state.copy || !moves.length) return moves;
  const { frame, derived } = moves[0];
  const places = frameAt(section, frame)?.places ?? derived;
  const front = Math.max(0, ...Object.values(places).map(place => place.z ?? 0));
  // Copy in reading order but keep the group's internal paint order in front of the originals.
  const stacked = [...moves].sort((a, b) => (places[a.id].z ?? 0) - (places[b.id].z ?? 0));
  const byId = new Map(stacked.map((move, index) => [move.id, { ...move, z: front + index + 1 }]));
  const blocks = new Map(section.blocks.map(block => [block.id, block]));
  /** @type {DragOp[]} */
  const ops = [];
  dropCopies(section.id, moves.map(({ id, area }) => ({ id, target: area })), {
    copy(id) {
      const stem = `${id}-copy`;
      let cid = stem;
      for (let i = 2; blocks.has(cid); i++) cid = `${stem}-${i}`;
      const block = { ...structuredClone(blocks.get(id)), id: cid };
      blocks.set(cid, block);
      byId.set(cid, byId.get(id));
      ops.push({ op: 'insert-after', section: section.id, afterId: id, block });
      return cid;
    },
    place(id, area) {
      const source = byId.get(id);
      const { focal } = places[source.id];
      ops.push({ ...source, id, area, ...(focal && { focal: structuredClone(focal) }) });
    },
  });
  return ops;
}
