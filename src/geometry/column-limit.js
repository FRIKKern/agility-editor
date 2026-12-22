// The width under which an article's row of three stands one column below the other: the page then shows its Compact
// layout, so no column that is read gets narrower than 200 px, and none of numbers than 120. One number, worked out
// from the page's own measures each time and never stored; the editor, readers and Check page all ask here (0013).
import { LEAST_PX, NUMBERS_PX } from '../ops/side-by-side.js';
import { SITE_BREAKPOINT } from './breakpoints.js';
import { ownAt, placedBlocks } from './placed-blocks.js';

/** @typedef {import('../model/types.js').Section} Section */

const COLS = 24, REM = 16;
// What three equal columns get. One the author made narrower keeps its share wherever such a row would stand.
const EQUAL = 6;
// A page's side padding and its canvas's, then a block's own, on both sides (page-css.js, dev-live-page.mjs).
const PAGE_PX = 2 * (12 + 8), BLOCK_PX = 2 * 12;
const gapOf = (/** @type {unknown} */ token) => token === 'token:gap.s' ? 8 : token === 'token:gap.l' ? 24 : 16;
/** What a picture gets at most in the Compact layout of such a page, about its width in the Wide one. */
const CONTENT_PX = 600;
/** The canvas that holds it, and the room between the canvas's own edges, in rem. */
export const NARROW_PAGE = (CONTENT_PX + BLOCK_PX + 16) / REM, NARROW_ROOM = (CONTENT_PX + BLOCK_PX) / REM;

/** The columns beside each other where `placed[at]` starts: how many, the narrowest's span, and whether they are only
 * numbers. @param {readonly import('./placed-blocks.js').Placed[]} placed @param {number} at */
function across(placed, at) {
  const [row] = placed[at].area;
  let count = 0, span = COLS, number = true;
  // From the left: each time the block that starts first past the last column, then all that reach into it.
  for (let edge = 1; ;) {
    let left = Infinity, right = 0;
    for (let i = 0; i < placed.length; i++) {
      const { area } = placed[i];
      if (area[0] <= row && row < area[2] && area[1] >= edge && area[1] < left) left = area[1];
    }
    if (left === Infinity) return { count, span, number };
    right = left + 1;
    for (let grew = true; grew;) {
      grew = false;
      for (let i = 0; i < placed.length; i++) {
        const { area } = placed[i];
        if (area[0] > row || row >= area[2] || area[1] < left || area[1] >= right) continue;
        if (!placed[i].number) number = false;
        if (area[3] <= right) continue;
        right = area[3];
        grew = true;
      }
    }
    count++;
    if (right - left < span) span = right - left;
    edge = right;
  }
}

/** In rem, so larger text gets it sooner; 0 for a page with no such limit: one without the article look, without a row
 * of three, with a row of four or more, or whose columns are wide enough wherever Wide shows. Three uneven columns go
 * over where three equal ones do, never sooner: a wide window keeps what the author made.
 * @param {Section | null | undefined} section */
export function columnLimit(section) {
  if (ownAt(section, 'layout', 'article') !== true) return 0;
  const wide = ownAt(section, 'layout', 'frames', 'wide');
  if (ownAt(wide, 'cols') !== COLS) return 0;
  const placed = placedBlocks(section, ownAt(wide, 'places')), gap = gapOf(ownAt(section, 'layout', 'grid', 'gap'));
  const inset = ownAt(section, 'variant') === 'inset' ? 2 * 24 : 0;
  let most = 1, px = 0;
  for (let i = 0; i < placed.length; i++) {
    const { count, span: narrowest, number } = across(placed, i);
    if (count > most) most = count;
    if (count !== 3) continue;
    const span = narrowest > EQUAL ? narrowest : EQUAL, least = number ? NUMBERS_PX : LEAST_PX;
    const own = (least + BLOCK_PX - (span - 1) * gap) * COLS / span + (COLS - 1) * gap + PAGE_PX + inset;
    if (own > px) px = own;
  }
  return most === 3 && px > SITE_BREAKPOINT.px ? px / REM : 0;
}

/** The narrowest page at 16 px text that shows Wide, in px. @param {Section | null | undefined} section */
export const wideFrom = (section) => Math.max(SITE_BREAKPOINT.px, columnLimit(section) * REM);
