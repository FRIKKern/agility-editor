// What a move and a resize share: the area a block has in a frame at the press, its drawn box on a snapshot, and the
// one `place` op a drop makes. Pure. Areas are [rowStart, colStart, rowEnd, colEnd] on grid lines, ends exclusive.
import { frameAt } from '../../model/place.js';

/** @typedef {import('../../geometry/snapshot.js').Snapshot} Snapshot */
/** @typedef {[number, number, number, number]} Area */
/** @typedef {{ x: number, y: number, width: number, height: number }} Box pixels, y from the grid's top */

/**
 * The block's area in the frame: its place in a pinned frame, or its derived box when the frame is derived.
 * @param {any} section @param {string} frame @param {string} id @param {Record<string, { area: number[] }>} [derived]
 * @returns {Area}
 */
export function areaOf(section, frame, id, derived) {
  const f = frameAt(section, frame);
  if (!f) throw new Error(`${frame} is not a frame of this section`);
  const place = (f.places ?? derived)?.[id];
  if (!place) throw new Error(`${id} has no place in ${frame}${f.places ? '' : ': pass its derived boxes'}`);
  return /** @type {Area} */ ([...place.area]);
}

/**
 * Where an area draws while held: rows on a uniform pitch (the smallest row plus the gap), as the grid shows them.
 * @param {Snapshot} m @param {Area} area @returns {Box}
 */
export function boxOf(m, [r0, c0, r1, c1]) {
  const x = m.colStart[c0 - 1];
  return { x, y: (r0 - 1) * m.pitch, width: m.colEnd[c1 - 2] - x, height: (r1 - r0) * m.pitch - m.rg };
}

/**
 * The drop: one `place` op to the target, or null when the target is where the block started. A derived frame's
 * op carries its derived boxes, which pin it (docs/SEAMS.md seam 2 rule 1).
 * @param {{ sid: string, frame: string, id: string, orig: Area, target: Area, derived?: any }} state
 * @returns {import('../../ops/place.js').PlaceOp | null}
 */
export function dropOp({ sid, frame, id, orig, target, derived }) {
  if (orig.every((v, i) => v === target[i])) return null;
  return { op: 'place', section: sid, frame, id, area: [...target],
    ...(derived && { derived: structuredClone(derived) }) };
}
