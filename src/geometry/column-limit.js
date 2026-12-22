// The width under which an article's row of three stands one column below the other: the page then shows its Compact
// layout, so no column gets narrower than 200 px. One number, worked out from the page's own measures each time and
// never stored; the editor, readers and Check page all ask here (decision 0013).
import { articleLook } from '../model/article.js';
import { SITE_BREAKPOINT } from './breakpoints.js';

/** @typedef {import('../model/types.js').Section} Section */

const LEAST_PX = 200, COLS = 24, REM = 16;
// A page's side padding and its canvas's, then a block's own, on both sides (page-css.js, dev-live-page.mjs).
const PAGE_PX = 2 * (12 + 8), BLOCK_PX = 2 * 12;
const GAPS = new Map([['token:gap.s', 8], ['token:gap.m', 16], ['token:gap.l', 24]]);
/** What a picture gets at most in the Compact layout of such a page, about its width in the Wide one. */
const CONTENT_PX = 600;
/** The canvas that holds it, and the room between the canvas's own edges, in rem. */
export const NARROW_PAGE = (CONTENT_PX + BLOCK_PX + 16) / REM, NARROW_ROOM = (CONTENT_PX + BLOCK_PX) / REM;

/** The most columns side by side on one row, and the span of the narrowest row of three equal ones. Three that the
 * author made uneven stay as they were made: a narrow one among them would give a wide window the phone's layout.
 * @param {number[][]} areas */
function rows(areas) {
  let most = 1, span = COLS;
  for (const [row] of areas) {
    const across = areas.filter(([top, , bottom]) => top <= row && row < bottom).sort((a, b) => a[1] - b[1]);
    /** @type {number[][]} */ const columns = [];
    for (const [, left, , right] of across) {
      const last = columns.at(-1);
      if (last && left < last[1]) last[1] = Math.max(last[1], right);
      else columns.push([left, right]);
    }
    most = Math.max(most, columns.length);
    const spans = columns.map(([left, right]) => right - left);
    if (spans.length === 3 && new Set(spans).size === 1) span = Math.min(span, spans[0]);
  }
  return { most, span };
}

/** In rem, so larger text gets it sooner; 0 for a page with no such limit: one without the article look, without a row
 * of three equal columns, with a row of four or more, or whose columns are wide enough wherever Wide shows.
 * @param {Section | null | undefined} section */
export function columnLimit(section) {
  const wide = section && articleLook(section) ? section.layout.frames?.wide : undefined;
  if (!wide?.places || wide.cols !== COLS) return 0;
  const areas = Object.values(wide.places).map((place) => place?.area)
    .filter((area) => Array.isArray(area) && area.length === 4);
  const { most, span } = rows(areas);
  if (most !== 3) return 0;
  const gap = GAPS.get(section.layout.grid?.gap) ?? 16;
  const inset = section.variant === 'inset' ? 2 * 24 : 0;
  const px = (LEAST_PX + BLOCK_PX - (span - 1) * gap) * COLS / span + (COLS - 1) * gap + PAGE_PX + inset;
  return px > SITE_BREAKPOINT.px ? px / REM : 0;
}

/** The narrowest page at 16 px text that shows Wide, in px. @param {Section | null | undefined} section */
export const wideFrom = (section) => Math.max(SITE_BREAKPOINT.px, columnLimit(section) * REM);
