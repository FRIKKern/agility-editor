// How a page with a column limit (geometry/column-limit.js) is drawn below it: its Compact layout, in the middle and no
// wider than its pictures are worth. Readers get it from the page's style sheet, the editor from its canvas's inset.
import { columnLimit, NARROW_PAGE, NARROW_ROOM } from '../geometry/column-limit.js';
import { rowAir, rowSpace } from '../geometry/row-air.js';
import { field } from './grid-read.js';

export { columnLimit, rowAir, rowSpace };

/** @typedef {import('../model/types.js').Section} Section */

/** Inset narrows the content with the large spacing token on both sides. Keep the viewport and grid lines intact.
 * @param {{ variant?: unknown } | null | undefined} section */
export const sectionPadding = (section) => field(section, 'variant') === 'inset' ? 'var(--agility-gap-l)' : '';

/** The canvas's inset in a frame. Its own width is --agility-vw's (chrome/canvas-fit.js); the gutter comes on top.
 * @param {Section} section @param {string} frame */
export function canvasInset(section, frame) {
  const own = sectionPadding(section);
  if (frame !== 'compact' || !columnLimit(section)) return own;
  return `max(${own || 'var(--agility-gap-s)'}, (100*var(--agility-vw, 1vw) - ${NARROW_ROOM}rem)/2 - var(--pad))`;
}

/** A reader page's rule for the same, beside its frame's grid rules.
 * @param {Section} section @param {string} frame @param {string} scope */
export const narrowCss = (section, frame, scope) => frame === 'compact' && columnLimit(section)
  ? `\n${scope}{box-sizing:border-box;inline-size:100%;max-inline-size:${NARROW_PAGE}rem;margin-inline:auto}` : '';
