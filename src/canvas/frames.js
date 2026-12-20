// Which frame a section draws and where its blocks go (seam 1): grid.js re-exports these, so callers keep one import.
import { compactSuggestion } from '../geometry/compact-policy.js';
import { frameAt, frameNames, isImpliedFrame, isPinned } from '../model/place.js';

export { frameAt };

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Place} Place */

/** Only the reference column and its derived views allow reading-order moves.
 * A saved secondary layout owns its rows, whether or not it carries a pin note.
 * @param {Section} section @param {string} [frameName] */
export function articleColumn(section, frameName = 'wide') {
  const { frames, relations } = section.layout;
  const wide = frames?.wide, frame = frames?.[frameName];
  if (wide?.cols !== 24 || !wide.ref || !wide.places || wide.pin || relations?.length) return false;
  if (frameName !== 'wide' && (frame?.pin || frame?.places)) return false;
  const blocks = section.blocks;
  if (!blocks?.length) return false;
  let end = 1;
  for (let i = 0; i < blocks.length; i++) {
    const id = blocks[i]?.id;
    const area = typeof id === 'string' && placeOf(wide.places, id)?.area;
    if (!area || area[1] !== 5 || area[3] !== 21 || !(area[0] >= end && area[2] > area[0])) return false;
    end = area[2];
  }
  return true;
}

// Row sizing depends on the drawn frame alone. Horizontal nudges keep the same track heights, as do
// pinning a suggestion, editing a focal point and reordering the reading list over a saved composition.
// This does not grant reading-order moves. Those require the exact centred column above.
const sort = Array.prototype.sort, apply = Reflect.apply;
/** @param {Place[]} placed @param {number} count @param {number} cols */
export function fitRows(placed, count, cols) {
  const span = cols === 24 ? 16 : cols === 8 ? 8 : 0;
  if (!span || !count || placed.length !== count) return false;
  // Compact grids are full-width by default. A lone box has no inter-block rhythm to fit.
  // Eight short tracks already make a full grid row. Keep those explicitly tall boxes at their own scale.
  if (cols === 8 && count < 2) return false;
  for (let i = 0; i < count; i++) {
    const area = placed[i]?.area;
    if (!area || area[3] - area[1] !== span || !(area[2] > area[0])) return false;
    if (cols === 8 && area[2] - area[0] >= 8) return false;
  }
  apply(sort, placed, [(a, b) => a.area[0] - b.area[0]]);
  for (let i = 1; i < count; i++) {
    if (placed[i].area[0] < placed[i - 1].area[2]) return false;
  }
  return true;
}

const TOKEN_RE = /^token:([a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+)$/;

/** Converts a seam 1 grid token name such as "token:row.m" to a CSS custom-property reference. */
export function tokenVar(/** @type {string | undefined} */ token, /** @type {string} */ fallback) {
  const m = typeof token === 'string' ? token.match(TOKEN_RE) : null;
  const key = m ? m[1].replace(/\./g, '-') : fallback;
  return `var(--bark-grid-${key}, var(--agility-${key}))`;
}

/** Frame names `section` draws: the stored ones, and the compact frame a wide-only section implies (model/place.js). */
export function availableFrames(/** @type {Section | null} */ section) {
  return frameNames(section);
}

/**
 * The effective frame name on `section`: `frameName` when present or implied (a wide-only section's compact frame),
 * else the `ref` frame, else the first frame. Rendering, chrome and placement ops all use this so a missing frame never
 * splits view from edits.
 * @param {Section | null} section @param {string} frameName @returns {string}
 */
export function effectiveFrame(section, frameName) {
  const frames = section?.layout?.frames;
  if (!frames) return frameName;
  if (Object.hasOwn(frames, frameName) || isImpliedFrame(section, frameName)) return frameName;
  const ref = Object.keys(frames).find((k) => frames[k]?.ref === true);
  return ref ?? Object.keys(frames)[0] ?? frameName;
}

/** Block `id`'s own place in `places`, else undefined: an unplaced block named `constructor`, `toString` or
 * `__proto__` must not read the prototype's member as its place. @param {Record<string, Place>} places
 * @param {string} id @returns {Place | undefined} */
export const placeOf = (places, id) => Object.hasOwn(places, id) ? places[id] : undefined;

/**
 * The places to draw for `frameName`: the effective frame's own pinned places, or derived boxes from the reference
 * frame (seam 1 rule 3). The derived boxes are the M0 suggestion (compact-policy.js), which every edit in a derived
 * frame writes as its places, so pinning it moves nothing.
 * @param {Section | null} section @param {string} frameName @returns {Record<string, Place>}
 */
export function resolvePlaces(section, frameName) {
  const frames = section?.layout?.frames;
  if (!frames) return {};
  const active = effectiveFrame(section, frameName);
  const frame = frameAt(section, active);
  if (!frame) return {};
  if (isPinned(frame)) return frame.places ?? {};
  const ref = Object.values(frames).find((f) => f?.ref === true);
  return ref && section ? compactSuggestion(section, ref, frame.cols) : {};
}
