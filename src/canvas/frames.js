// Which frame a section draws and where its blocks go (seam 1): grid.js re-exports these, so callers keep one import.
import { compactSuggestion } from '../geometry/compact-policy.js';
import { frameAt, frameNames, isImpliedFrame, isPinned } from '../model/place.js';

export { frameAt };

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Place} Place */

const values = Object.values;

/** The starter's centred 16-track column. Compact uses the same rhythm as its wide reference.
 * Leave explicitly sized free grids alone, including the original side-by-side M1 page.
 * @param {Section} section */
export function articleColumn(section) {
  const wide = section.layout?.frames?.wide;
  if (wide?.cols !== 24 || !wide.ref || !wide.places) return false;
  const places = values(wide.places);
  for (let i = 0; i < places.length; i++) {
    const area = places[i]?.area;
    if (area?.[1] === 5 && area[3] === 21) return true;
  }
  return false;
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
