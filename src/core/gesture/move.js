// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// updateMove and endGesture's drop for one block, adapted: pure functions on a section, a frame and a snapshot, a
// pointer y read from the grid's top, and one `place` op on the drop instead of a model write. The margin-track tables,
// the centre snap, groups, drops on another section or a stack, and the ghost's clamp to the grid stay out.

import { snapColumn, snapRow } from '../../geometry/snap.js';
import { dragAxis } from './drag-axis.js';
import { areaOf, boxOf, dropOp } from './drop.js';

/** @typedef {import('../../geometry/snapshot.js').Snapshot} Snapshot */
/** @typedef {import('./drop.js').Area} Area */
/** @typedef {import('./drop.js').Box} Box */
/** @typedef {{ x: number, y: number, shift?: boolean }} Pointer x on the snapshot's scale, y from the grid's top */
/**
 * @typedef {{ sid: string, frame: string, id: string, m: Snapshot, orig: Area, target: Area, ghost: Box,
 *   x0: number, y0: number, grab: { x: number, y: number }, axis: 'rows' | 'cols' | null, derived?: object }} MoveState
 */

/**
 * The press on a block: where it is, and where the pointer holds it (the grab offset, kept for the whole drag).
 * @param {any} section @param {string} frame @param {string} id @param {Pointer} pointer @param {Snapshot} snapshot
 * @param {{ derived?: Record<string, { area: number[] }> }} [opts] a derived frame's boxes
 * @returns {MoveState}
 */
export function startMove(section, frame, id, pointer, snapshot, { derived } = {}) {
  const orig = areaOf(section, frame, id, derived);
  const ghost = boxOf(snapshot, orig);
  const grab = { x: pointer.x - ghost.x, y: pointer.y - ghost.y };
  return { sid: section.id, frame, id, m: snapshot, orig, target: orig, ghost, x0: pointer.x, y0: pointer.y, grab,
    axis: null, ...(derived && { derived }) };
}

/**
 * A pointer move: the ghost follows the pointer by the grab offset, and the target is the area the snap rules give.
 * Shift keeps the axis the pointer moved most along (drag-axis.js). Returns the next state; the input is not changed.
 * @param {MoveState} state @param {Pointer} pointer @returns {MoveState}
 */
export function updateMove(state, pointer) {
  const { m, grab, orig: [r0, c0, r1, c1] } = state;
  const w = c1 - c0, h = r1 - r0;
  const home = boxOf(m, state.orig);
  const axis = dragAxis(pointer.x - state.x0, pointer.y - state.y0, !!pointer.shift);
  const left = axis === 'cols' ? home.x : pointer.x - grab.x;
  const top = axis === 'rows' ? home.y : pointer.y - grab.y;
  const last = m.colStart.length + 1;
  // A block that starts on the left margin track goes as far as the last column, not the right margin.
  const cMax = Math.max(c0, (c0 === 1 ? last - 1 : last) - w);
  // The edge in front decides (FE:G4): the right one going right, the left one going left. A block on the left margin
  // track goes right by its left edge, as its width is about to change.
  const dx = left - home.x;
  let nc0 = dx > 0 && c0 > 1 ? snapColumn(m, c1, dx, 1 + w, cMax + w) - w : snapColumn(m, c0, dx, 1, cMax);
  // From the left margin track the last step waits for the right edge to pass the right margin's middle.
  if (c0 === 1 && nc0 === cMax && cMax > c0 && snapColumn(m, c1, dx, c1, last) !== last) nc0 = cMax - 1;
  // Rows go by the pitch (FE:R3) and stop at the top.
  const nr0 = Math.max(1, snapRow(m, r0, top - home.y));
  return { ...state, target: [nr0, nc0, nr0 + h, nc0 + w], ghost: { ...home, x: left, y: top }, axis };
}

/**
 * The drop: one `place` op to the target, or null when it lands where it started.
 * @param {MoveState} state
 */
export const endMove = (state) => dropOp(state);
