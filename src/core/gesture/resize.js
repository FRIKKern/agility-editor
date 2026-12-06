// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// updateResize and endGesture's drop for one block, adapted: pure functions on a section, a frame and a snapshot, a
// pointer y read from the grid's top, a floor in columns passed in, and one `place` op on the drop. The rows a block's
// content needs, the margin-track east rule, groups and the grid's bottom edge stay with the caller.

import { snapColumn, snapRow } from '../../geometry/snap.js';
import { keepsShape, ratioOf, shapeRows } from './resize-ratio.js';
import { mirrorsPull, mirrorSpan, mirrorArea } from './resize-mirror.js';
import { areaOf, boxOf, dropOp } from './drop.js';

/** @typedef {import('../../geometry/snapshot.js').Snapshot} Snapshot */
/** @typedef {import('./drop.js').Area} Area */
/** @typedef {import('./drop.js').Box} Box */
/** @typedef {{ x: number, y: number, shift?: boolean, alt?: boolean }} Pointer y from the grid's top */
/**
 * @typedef {{ sid: string, frame: string, id: string, dir: string, m: Snapshot, orig: Area, target: Area, ghost: Box,
 *   x0: number, y0: number, leastCols: number, ratio0: number, derived?: object }} ResizeState
 */

const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));

/**
 * The press on a handle: `dir` is n, s, e, w or a corner (ne, nw, se, sw). The step counts from the press, wherever
 * on the handle that was. `leastCols` is the block's floor in columns (default 1).
 * @param {any} section @param {string} frame @param {string} id @param {string} dir @param {Pointer} pointer
 * @param {Snapshot} snapshot @param {{ derived?: Record<string, { area: number[] }>, leastCols?: number }} [opts]
 * @returns {ResizeState}
 */
export function startResize(section, frame, id, dir, pointer, snapshot, { derived, leastCols = 1 } = {}) {
  const orig = areaOf(section, frame, id, derived);
  const ghost = boxOf(snapshot, orig);
  return { sid: section.id, frame, id, dir, m: snapshot, orig, target: orig, ghost, x0: pointer.x, y0: pointer.y,
    leastCols, ratio0: ratioOf(ghost), ...(derived && { derived }) };
}

/**
 * A pointer move: the ghost's pulled edge follows the pointer, stopping at the block's floor and the grid's sides,
 * and the target snaps (FE:G4, FE:R3). Shift on a corner keeps the shape; Alt mirrors the pull about the centre.
 * The edges not pulled stay where they were. Returns the next state; the input is not changed.
 * @param {ResizeState} state @param {Pointer} pointer @returns {ResizeState}
 */
export function updateResize(state, pointer) {
  const { m, dir, orig, leastCols, ratio0 } = state;
  let [r0, c0, r1, c1] = orig;
  const dx = pointer.x - state.x0, dy = pointer.y - state.y0;
  const last = m.colStart.length + 1;
  const gl = m.colStart[0], gr = m.colEnd[m.colEnd.length - 1];
  const home = boxOf(m, orig);
  const left0 = home.x, right0 = home.x + home.width;
  let L = left0, R = right0;
  // The floor in pixels, so the ghost is never narrower than the columns it can end at.
  const leastPx = m.colEnd[leastCols] - m.colStart[1];
  if (dir.includes('e')) R = clamp(R + dx, L + leastPx, gr);
  if (dir.includes('w')) L = clamp(L + dx, gl, R - leastPx);
  const mirror = mirrorsPull({ altKey: pointer.alt }, false);
  if (mirror && /[ew]/.test(dir))
    [L, R] = mirrorSpan(left0, right0, dir.includes('e') ? R - right0 : left0 - L, leastPx, gl, gr, false);
  if (dir.includes('e')) c1 = snapColumn(m, c1, dx, Math.min(c0 + leastCols, last), last);
  if (dir.includes('w')) c0 = snapColumn(m, c0, dx, 1, Math.max(1, c1 - leastCols));
  if (dir.includes('s')) r1 = Math.max(r0 + 1, snapRow(m, r1, dy));
  if (dir.includes('n')) r0 = Math.min(r1 - 1, Math.max(1, snapRow(m, r0, dy)));
  const shape = keepsShape({ shiftKey: pointer.shift }, dir) && ratio0;
  if (shape) [r0, c0, r1, c1] = shapeRows(m, ratio0, [r0, c0, r1, c1], dir);
  if (mirror) [r0, c0, r1, c1] = mirrorArea(dir, orig, [r0, c0, r1, c1], leastCols, last);
  // The ghost's height: one row at the least; with Shift the corner follows the block's diagonal.
  const least = m.pitch - m.rg, bottom0 = home.y + home.height;
  let T = home.y, B = bottom0;
  const keptH = shape ? (R - L) / ratio0 : 0;
  if (dir.includes('s')) B = Math.max(T + least, shape ? T + keptH : B + dy);
  if (dir.includes('n')) T = clamp(shape ? B - keptH : T + dy, 0, B - least);
  if (mirror && /[ns]/.test(dir))
    [T, B] = mirrorSpan(home.y, bottom0, dir.includes('s') ? B - bottom0 : home.y - T, least, 0, Infinity, false);
  return { ...state, target: [r0, c0, r1, c1], ghost: { x: L, y: T, width: R - L, height: B - T } };
}

/**
 * The drop: one `place` op to the target, or null when it is the area at the press.
 * @param {ResizeState} state
 */
export const endResize = (state) => dropOp(state);
