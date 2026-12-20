// Which frame a section draws and where its blocks go (seam 1): grid.js re-exports these, so callers keep one import.
import { compactSuggestion } from '../geometry/compact-policy.js';
import { frameAt, frameNames, isImpliedFrame, isPinned } from '../model/place.js';
import { field, larger, lengthOf, put, saved, textOf } from './grid-read.js';

export { frameAt };

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Place} Place */

// The reference uses block order. A secondary frame owns its visual order even when the reference
// changes underneath it. Deriving and then pinning identical areas must yield the same row sizes.
const { sort, slice } = Array.prototype, apply = Reflect.apply;
export const ARTICLE_LEFT = 5, ARTICLE_RIGHT = 21;

/** One non-overlapping stack. Only a centred, fully placed reference can accept reading-order edits.
 * @param {Section} section @param {string} [frameName]
 * @param {{cols: number, rows: Place[], saved: number}} [drawn] resolved rows for display only */
export function articleColumn(section, frameName = 'wide', drawn) {
  const { frames, relations } = section.layout;
  const wide = frames?.wide, frame = frames?.[frameName];
  if (!drawn) {
    if (!wide?.ref || wide.cols !== 24 || !wide.places || wide.pin || relations?.length) return false;
    if (frameName !== 'wide' && (frame?.pin || frame?.places)) return false;
  }
  const count = section.blocks?.length, cols = drawn?.cols ?? 24;
  if (!count || (cols !== 8 && cols !== 24) || (cols === 8 && count < 2)) return false;
  if (drawn && (!drawn.saved || drawn.rows.length !== count)) return false;
  const left = cols === 8 ? 1 : ARTICLE_LEFT, right = cols === 8 ? 9 : ARTICLE_RIGHT;
  let end = 1, anchored = false;
  for (let i = 0; i < count; i++) {
    const id = section.blocks[i]?.id;
    if (typeof id !== 'string') return false;
    const place = drawn ? drawn.rows[i] : placeOf(wide.places, id);
    const area = place?.area;
    if (!area || !(area[0] >= end && area[2] > area[0] && area[3] > area[1])) return false;
    end = area[2];
    if (area[1] >= left && area[3] <= right) {
      anchored = true;
      continue;
    }
    if (!drawn || cols !== 24) return false;
    if (i >= drawn.saved) continue; // trailing full-width fallback
    // A group nudged horizontally retains its track heights (C02). A single displaced box or
    // a wholly off-centre composition is a manual grid. Neither can opt into reading-order edits.
    if (area[3] - area[1] !== right - left) return false;
    const aligned = (/** @type {number} */ index) => {
      const other = drawn.rows[index]?.area;
      return other?.[1] === area[1] && other[3] === area[3];
    };
    if (!aligned(i - 1) && !aligned(i + 1)) return false;
  }
  return anchored;
}

/** Resolve seam 1 fallback rows once, before measuring and drawing. Never save them or add resize handles.
 * @param {Section} section @param {string} name @param {number} cols @param {boolean} fit */
export function canvasRows(section, name, cols, fit) {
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
  const order = fit && cols === 8 ? apply(slice, rows, []) : rows;
  if (order !== rows) apply(sort, order, [(a, b) => a.area[0] - b.area[0]]);
  const article = fit && articleColumn(section, name, { cols, rows: order, saved: placed.length });
  return { places, rows, article };
}

/** A deliberately tall mobile box keeps its authored minimum locally, without expanding unrelated rows.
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
