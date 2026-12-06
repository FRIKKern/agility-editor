// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/resize-mirror.js
// Alt held during a handle pull on one block resizes it evenly about its centre (ours, not read on the oracle):
// what the pulled edge moved from the press, the opposite edge moves the other way. A corner does it on both axes.
// The mirrored edge stops at the grid's sides and at row 1; a shrink stops where the block would go under its floor.
// A group's box does the same (group-ratio.js in Fluid Editor, not ported). Read on every move, so pressing or
// letting go of Alt mid-pull switches at the next one.

/** @typedef {[number, number, number, number]} Area [r0, c0, r1, c1], exclusive ends */

// A lone block's pull with Alt held now.
/** @type {(e: { altKey?: boolean }, group: unknown) => boolean} */
export const mirrorsPull = (e, group) => !!e.altKey && !group;

// One axis: o0, o1 the span at the press, d how far the pulled edge went out (in is negative). Both edges move by d,
// a shrink by no more than keeps `least`, and each stops at lo and hi. Whole lines unless `whole` is false (pixels).
/** @returns {[number, number]} */
export function mirrorSpan(o0, o1, d, least, lo, hi, whole = true) {
  const half = (o1 - o0 - least) / 2;
  const k = Math.max(d, -Math.max(0, whole ? Math.floor(half) : half));
  return [Math.max(lo, o0 - k), Math.min(hi, o1 + k)];
}

// The area [r0, c0, r1, c1] after the snap, mirrored from the area at the press for the handle `dir`.
/**
 * @param {string} dir @param {Area} orig @param {Area} area @param {number} leastCols @param {number} lastLine
 * @returns {Area}
 */
export function mirrorArea(dir, orig, area, leastCols, lastLine) {
  const [or0, oc0, or1, oc1] = orig;
  let [r0, c0, r1, c1] = area;
  if (dir.includes('e')) [c0, c1] = mirrorSpan(oc0, oc1, c1 - oc1, leastCols, 1, lastLine);
  else if (dir.includes('w')) [c0, c1] = mirrorSpan(oc0, oc1, oc0 - c0, leastCols, 1, lastLine);
  if (dir.includes('s')) [r0, r1] = mirrorSpan(or0, or1, r1 - or1, 1, 1, Infinity);
  else if (dir.includes('n')) [r0, r1] = mirrorSpan(or0, or1, or0 - r0, 1, 1, Infinity);
  return [r0, c0, r1, c1];
}
