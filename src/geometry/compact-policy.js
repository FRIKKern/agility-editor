// The compact-frame policy the M0 number chose (docs/SEAMS.md seam 1 rule 3): both kill-test scores sit in the 50-80
// band, so a new compact frame starts pinned from the wide reading-order suggestion and the author edits it.
// compactSuggestion is the one suggestion the editor uses: the canvas and live page draw a derived frame with it, and
// every edit that pins a derived frame (seam 2 rule 1) writes it, so that frame is the one initCompactFrame starts.
import { COMPACT_COLS, isPinned, validateSection } from '../model/place.js';
import { suggestCompact } from './derive.js';

/** @typedef {import('../model/types.js').Frame} Frame */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {'derive' | 'pin-suggestion' | 'author-only'} CompactMode */

export const M0_DEFAULT_POLICY = Object.freeze({
  baselineScore: 59.9,
  deriverScore: 56.7,
  deriveAbove: 80,
  suggestAbove: 50,
  defaultMode: 'pin-suggestion',
  compactCols: COMPACT_COLS,
});

/**
 * @param {number} agreementPct
 * @param {{ deriveAbove: number, suggestAbove: number }} [cutoffs]
 * @returns {CompactMode}
 */
export function chooseCompactMode(agreementPct, cutoffs = {
  deriveAbove: M0_DEFAULT_POLICY.deriveAbove,
  suggestAbove: M0_DEFAULT_POLICY.suggestAbove,
}) {
  if (!Number.isFinite(agreementPct) || agreementPct < 0 || agreementPct > 100) {
    throw new RangeError('Agreement must be a finite number from 0 to 100');
  }
  const suggestAbove = cutoffs?.suggestAbove;
  const deriveAbove = cutoffs?.deriveAbove;
  if (!Number.isFinite(suggestAbove) || !Number.isFinite(deriveAbove) ||
    suggestAbove < 0 || suggestAbove > deriveAbove || deriveAbove > 100) {
    throw new RangeError('Cutoffs must satisfy 0 <= suggestAbove <= deriveAbove <= 100');
  }
  if (agreementPct >= deriveAbove) return 'derive';
  if (agreementPct >= suggestAbove) return 'pin-suggestion';
  return 'author-only';
}

/** @param {Section} section */
function checkSection(section) {
  const [fault] = validateSection(section);
  if (fault) throw new RangeError(`${fault.message} (${fault.path})`);
}

/**
 * The derived boxes of a compact frame of `cols` columns, from the reference frame `wide`: suggestCompact, keyed so a
 * block id that names an Object.prototype property (such as __proto__) still gets its own box.
 * @param {Section} section @param {Frame | undefined} wide @param {number} cols @returns {Record<string, Place>}
 */
export function compactSuggestion(section, wide, cols) {
  const widePlaces = Object.entries(wide?.places ?? {});
  const blocks = section.blocks ?? [];
  if (!blocks.some(({ id }) => id in Object.prototype) && !widePlaces.some(([id]) => id in Object.prototype)) {
    return suggestCompact(section, wide, cols);
  }
  // Prefix ids so the deriver can use plain objects even for block ids such as __proto__.
  const places = Object.fromEntries(widePlaces.map(([id, place]) => [`:${id}`, place]));
  const keyedBlocks = blocks.map(({ id }) => ({ id: `:${id}` }));
  const suggestion = suggestCompact({ blocks: keyedBlocks }, { cols: wide?.cols ?? cols, places }, cols);
  return Object.fromEntries(Object.entries(suggestion).map(([id, place]) => [id.slice(1), place]));
}

/**
 * @param {Section} section
 * @param {{ cols?: number, mode?: CompactMode, by?: string, reason?: string }} [options]
 */
export function initCompactFrame(section, {
  cols = M0_DEFAULT_POLICY.compactCols,
  mode = M0_DEFAULT_POLICY.defaultMode,
  by = 'm0-default',
  reason = 'starts pinned from the wide reading-order suggestion',
} = {}) {
  const nextSection = structuredClone(section);
  const wide = nextSection?.layout?.frames?.wide;
  if (wide?.ref !== true) throw new RangeError('A wide frame with ref: true is required');
  if (!Number.isInteger(cols) || cols < 1) throw new RangeError('Compact cols must be a positive integer');
  checkSection(nextSection);

  const suggestion = compactSuggestion(nextSection, wide, cols);
  const pin = { by, reason };
  /** @type {Frame} */
  let compact;
  switch (mode) {
    case 'pin-suggestion': compact = { cols, pin, places: suggestion }; break;
    case 'derive': compact = { cols }; break;
    case 'author-only': compact = { cols, pin, places: {} }; break;
    default: throw new RangeError('Unknown compact mode');
  }
  nextSection.layout.frames.compact = compact;
  checkSection(nextSection);
  return { section: nextSection, mode, suggestion };
}

/**
 * @param {Section} section
 * @param {number} [cols]
 * @returns {{ pinned: boolean, places: Record<string, Place> }}
 */
export function resolveCompactPlaces(section, cols = M0_DEFAULT_POLICY.compactCols) {
  const { wide, compact } = section.layout?.frames ?? {};
  if (!isPinned(compact)) {
    const ref = wide?.ref === true ? wide : undefined;
    return { pinned: false, places: compactSuggestion(section, ref, compact?.cols ?? cols) };
  }

  const places = new Map(Object.entries(compact.places));
  let row = 1;
  for (const { area } of places.values()) row = Math.max(row, area[2]);
  for (const { id } of section.blocks) {
    if (places.has(id)) continue;
    places.set(id, { area: [row, 1, row + 1, compact.cols + 1] });
    row++;
  }
  return { pinned: true, places: Object.fromEntries(places) };
}
