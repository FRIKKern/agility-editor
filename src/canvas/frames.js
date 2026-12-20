// Which frame a section draws and where its blocks go (seam 1): grid.js re-exports these, so callers keep one import.
import { compactSuggestion } from '../geometry/compact-policy.js';
import { ARTICLE_LEFT, ARTICLE_RIGHT, articleColumn } from '../model/article.js';
import { frameAt, frameNames, isImpliedFrame, isPinned } from '../model/place.js';
import { field, larger, lengthOf, put, saved, textOf } from './grid-read.js';

export { articleColumn, frameAt };

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Place} Place */

const { apply } = saved;

/** Resolve seam 1 fallback rows once, before measuring and drawing. Never save them or add resize handles.
 * @param {Section} section @param {string} name @param {number} cols */
export function canvasRows(section, name, cols) {
  const places = resolvePlaces(section, name);
  const placed = apply(saved.valuesOf, undefined, [places]);
  let next = 1;
  for (let i = 0; i < placed.length; i++) {
    const area = field(placed[i], 'area');
    if (lengthOf(area) >= 0) next = larger(next, /** @type {number} */ (field(area, '2')));
  }
  /** @type {Place[]} */ const rows = [];
  const blocks = field(section, 'blocks'), count = lengthOf(blocks);
  for (let i = 0; i < count; i++) {
    const id = textOf(field(field(blocks, `${i}`), 'id'));
    const place = id && placeOf(places, id);
    put(rows, i, place && field(place, 'area') ? place : { area: [next, 1, ++next, cols + 1] });
  }
  return { places, rows, article: count > 0 && articleColumn(section) };
}

/** Keep a tall compact box at its authored minimum without expanding other article rows.
 * @param {HTMLElement} node @param {number[]} area @param {string} row */
export function keepTallBox(node, area, row) {
  const span = area[2] - area[0];
  if (span > 8) node.style.minBlockSize = `calc(${span} * ${row} + ${span - 1} * var(--agility-gap))`;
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

/** Reordering requires actual Wide slots in document order. A free grid may still use article typography.
 * @param {Section} section */
export function wideFlow(section, moving = '', article = articleColumn(section)) {
  if (!article) return false;
  const wide = section.layout.frames?.wide;
  if (!wide?.ref || wide.cols !== 24 || !wide.places || wide.pin || section.layout.relations?.length) return false;
  let end = 1;
  const count = lengthOf(section.blocks);
  for (let i = 0; i < count; i++) {
    const id = section.blocks[i]?.id;
    if (typeof id !== 'string') return false;
    const area = placeOf(wide.places, id)?.area;
    if (!area || area[0] < end) return false;
    if (area[1] < ARTICLE_LEFT || area[3] > ARTICLE_RIGHT) {
      // A sideways nudge may offset the moving block. It must still straddle the article's
      // centre line and fit the column width. Every other slot stays inside the column.
      const middle = (ARTICLE_LEFT + ARTICLE_RIGHT) / 2;
      if (id !== moving || area[1] >= middle || area[3] <= middle ||
        area[3] - area[1] > ARTICLE_RIGHT - ARTICLE_LEFT) return false;
    }
    end = area[2];
  }
  return count > 0;
}

/** @param {HTMLElement} canvas @param {Section | null} section */
export function articleFlags(canvas, section, article = false) {
  if (article) canvas.dataset.article = '';
  else delete canvas.dataset.article;
  if (section && wideFlow(section, '', article)) canvas.dataset.articleFlow = '';
  else delete canvas.dataset.articleFlow;
}
