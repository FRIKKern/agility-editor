// Which frame a section draws and where its blocks go (seam 1): grid.js re-exports these, so callers keep one import.
// effectiveFrame, availableFrames, resolvePlaces and placeOf read a section as own data only, through
// frame-reads.js: a getter never runs, an inherited, hidden or symbol key names no frame, each (object, key) and each
// key list is read once per call, and a throwing or revoked proxy holds nothing and throws nothing.
import { compactSuggestion } from '../geometry/compact-policy.js';
import {
  ARTICLE_LEFT, ARTICLE_RIGHT, articleAttribute, articleColumn, articleLook, articleMark,
} from '../model/article.js';
import { COMPACT_COLS, frameAt, isImpliedFrame } from '../model/place.js';
import { fresh, isRecord, itemsOf, keysOf, numbersOf, own, slot } from './frame-reads.js';
import { field, larger, lengthOf, put, saved, textOf } from './grid-read.js';
import { columnLimit, rowSpace } from './narrow-page.js';
export { canvasInset, sectionPadding } from './narrow-page.js';
export { startOnLine } from './text-line.js';

export { articleAttribute, articleColumn, articleLook, frameAt };

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('./frame-reads.js').Reads} Reads */

const { apply } = saved;
const exec = RegExp.prototype.exec;

/** Resolve seam 1 fallback rows once, before measuring and drawing. Never save them or add resize handles.
 * @param {Section} section @param {string} name @param {number} cols @param {boolean} [quotes] rowSpace's */
export function canvasRows(section, name, cols, quotes = false) {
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
  // The editor draws no space of a quote's own, so there a quote gets all of it (geometry/row-air.js).
  return { places, rows, article: count > 0 && articleLook(section), space: rowSpace(section, name, places, quotes) };
}

/** Keep a tall compact box at its authored minimum without expanding other article rows.
 * @param {HTMLElement} node @param {number[]} area @param {string} row */
export function keepTallBox(node, area, row) {
  const span = area[2] - area[0];
  if (span > 8) node.style.minBlockSize = `calc(${span} * ${row} + ${span - 1} * var(--agility-gap))`;
}

const TOKEN_RE = /^token:([a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+)$/;

/** The section's own frames. @param {Reads} reads @param {unknown} section */
const framesOf = (reads, section) => own(reads, own(reads, section, 'layout'), 'frames');

/** Whether `frames` stores frame `name`. @param {Reads} reads @param {unknown} frames @param {unknown} name */
const stored = (reads, frames, name) => slot(reads, frames, name)?.enumerable === true;

/** Whether `frame` is the reference frame. @param {Reads} reads @param {unknown} frame */
const isRef = (reads, frame) => own(reads, frame, 'ref') === true;

/** model/place.js isImpliedFrame, asked of a copy of the two frames it reads, made through the cache: whether a
 * frame is implied stays that module's one answer, which grid.js reads through frameAt as well.
 * @param {Reads} reads @param {unknown} frames @param {string} name */
function implied(reads, frames, name) {
  const copy = { __proto__: null };
  if (stored(reads, frames, 'compact')) put(copy, 'compact', { __proto__: null });
  const ref = stored(reads, frames, 'wide') && isRef(reads, own(reads, frames, 'wide'));
  if (stored(reads, frames, 'wide')) put(copy, 'wide', { __proto__: null, ref });
  return isImpliedFrame({ __proto__: null, layout: { __proto__: null, frames: copy } }, name);
}

/** The first own frame that is the reference, as [name, frame]; else undefined. @param {Reads} reads
 * @param {unknown} frames @returns {[string, unknown] | undefined} */
function refOf(reads, frames) {
  const keys = keysOf(reads, frames);
  for (let i = 0; i < keys.length; i++) {
    const frame = slot(reads, frames, keys[i]);
    if (frame !== null && frame.enumerable && isRef(reads, frame.value)) return [keys[i], frame.value];
  }
}

/** The M0 suggestion from a copy of what compactSuggestion reads, made through the cache: block ids, and each
 * reference place's area and focal point. Two levels deep, so no cycle is walked; anything shared is read once.
 * @param {Reads} reads @param {unknown} section @param {unknown} ref @param {unknown} cols
 * @returns {Record<string, Place>} */
function suggestion(reads, section, ref, cols) {
  const blocks = itemsOf(reads, own(reads, section, 'blocks'));
  /** @type {{ id: string }[]} */ const ids = [];
  for (let i = 0; i < blocks.length; i++) {
    const id = own(reads, blocks[i], 'id', true);
    if (typeof id === 'string') put(ids, ids.length, { id });
  }
  const places = own(reads, ref, 'places'), keys = keysOf(reads, places);
  /** @type {Record<string, Place>} */ const kept = {};
  for (let i = 0; i < keys.length; i++) {
    const place = own(reads, places, keys[i]);
    const area = numbersOf(reads, own(reads, place, 'area', true), 4, true);
    if (area === undefined) continue;
    const focal = numbersOf(reads, own(reads, place, 'focal', true), 2, false);
    put(kept, keys[i], /** @type {Place} */ (focal === undefined ? { area } : { area, focal }));
  }
  return compactSuggestion(/** @type {Section} */ (/** @type {unknown} */ ({ blocks: ids })),
    /** @type {any} */ ({ places: kept }), /** @type {number} */ (cols));
}

/** Converts a seam 1 grid token name such as "token:row.m" to a CSS custom-property reference. */
export function tokenVar(/** @type {string | undefined} */ token, /** @type {string} */ fallback) {
  const m = typeof token === 'string' ? apply(exec, TOKEN_RE, [token]) : null;
  let key = m ? '' : fallback;
  if (m) for (let i = 0, name = m[1]; i < name.length; i++) key += name[i] === '.' ? '-' : name[i];
  return `var(--bark-grid-${key}, var(--agility-${key}))`;
}

/** Frame names `section` draws: the stored ones, and the compact frame a wide-only section implies (model/place.js). */
export function availableFrames(/** @type {Section | null} */ section) {
  const reads = fresh(), frames = framesOf(reads, section), keys = keysOf(reads, frames);
  /** @type {string[]} */ const names = [];
  for (let i = 0; i < keys.length; i++) if (stored(reads, frames, keys[i])) put(names, names.length, keys[i]);
  if (implied(reads, frames, 'compact')) put(names, names.length, 'compact');
  return names;
}

/** effectiveFrame on a per-call cache. @param {Reads} reads @param {unknown} section @param {string} frameName */
function effective(reads, section, frameName) {
  const frames = framesOf(reads, section);
  if (!frames) return frameName;
  if (stored(reads, frames, frameName) || implied(reads, frames, frameName)) return frameName;
  const ref = refOf(reads, frames);
  if (ref) return ref[0];
  const keys = keysOf(reads, frames);
  for (let i = 0; i < keys.length; i++) if (stored(reads, frames, keys[i])) return keys[i];
  return frameName;
}

/**
 * The effective frame name on `section`: `frameName` when present or implied (a wide-only section's compact frame),
 * else the `ref` frame, else the first frame. Rendering, chrome and placement ops all use this so a missing frame never
 * splits view from edits.
 * @param {Section | null} section @param {string} frameName @returns {string}
 */
export function effectiveFrame(section, frameName) {
  return effective(fresh(), section, frameName);
}

/** Block `id`'s own place in `places`, else undefined: an unplaced block named `constructor`, `toString` or
 * `__proto__` must not read the prototype's member as its place. One read, no cache: canvasRows and wideFlow call it
 * once per block. @param {Record<string, Place>} places
 * @param {string} id @returns {Place | undefined} */
export const placeOf = (places, id) => /** @type {Place | undefined} */ (own(null, places, id));

/**
 * The places to draw for `frameName`: the effective frame's own pinned places, or derived boxes from the reference
 * frame (seam 1 rule 3). The derived boxes are the M0 suggestion (compact-policy.js), which every edit in a derived
 * frame writes as its places, so pinning it moves nothing. The suggestion gets a copy of what it reads, made here,
 * so nothing is read twice.
 * @param {Section | null} section @param {string} frameName @returns {Record<string, Place>}
 */
export function resolvePlaces(section, frameName) {
  const reads = fresh(), frames = framesOf(reads, section);
  if (!frames) return {};
  const active = effective(reads, section, frameName);
  const frame = stored(reads, frames, active) ? own(reads, frames, active)
    : implied(reads, frames, active) ? { cols: COMPACT_COLS } : undefined;
  if (!frame) return {};
  const places = own(reads, frame, 'places');
  if (isRecord(places)) return /** @type {Record<string, Place>} */ (places);
  const ref = refOf(reads, frames);
  if (!ref) return {};
  return suggestion(reads, section, ref[1], own(reads, frame, 'cols'));
}

/** Reordering requires actual Wide slots in document order. A free grid may still use article typography.
 * Asked about a move, any block may stand aside: past it the others go in the same order as before. Asked about the
 * page itself, none may: that decides whether the phone's page follows, and how keys walk.
 * @param {Section} section @param {string | string[]} moving the block or blocks being moved
 * @param {boolean} [own] only those may stand aside, as for Shift and an arrow (../element/choose-blocks.js) */
export function wideFlow(section, moving = '', own = false) {
  if (!articleColumn(section)) return false;
  const wide = section.layout.frames?.wide;
  if (!wide?.ref || wide.cols !== 24 || !wide.places || wide.pin || section.layout.relations?.length) return false;
  let end = 1;
  const count = lengthOf(section.blocks), chosen = [moving].flat();
  for (let i = 0; i < count; i++) {
    const id = section.blocks[i]?.id;
    if (typeof id !== 'string') return false;
    const area = placeOf(wide.places, id)?.area;
    if (!area || area[0] < end) return false;
    if (area[1] < ARTICLE_LEFT || area[3] > ARTICLE_RIGHT) {
      // A block that stands aside must still straddle the article's centre line and fit the column width.
      const middle = (ARTICLE_LEFT + ARTICLE_RIGHT) / 2;
      if (!(own ? chosen.includes(id) : moving.length) || area[1] >= middle || area[3] <= middle ||
        area[3] - area[1] > ARTICLE_RIGHT - ARTICLE_LEFT) return false;
    }
    end = area[2];
  }
  return count > 0;
}

/** The look and the order each have their own mark. @param {HTMLElement} canvas @param {Section | null} section
 * @param {boolean} [article] whether the canvas has the article look */
export function articleFlags(canvas, section, article = false) {
  if (section && article) canvas.dataset.article = articleMark(section) ?? '';
  else delete canvas.dataset.article;
  if (section && wideFlow(section)) canvas.dataset.articleFlow = '';
  else delete canvas.dataset.articleFlow;
  const limit = columnLimit(section); // Read by chrome/canvas-fit.js, which picks the frame for a width.
  if (limit) canvas.dataset.columnLimit = String(limit);
  else delete canvas.dataset.columnLimit;
}
