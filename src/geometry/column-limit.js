// The width under which an article's row of three stands one column below the other: the page then shows its Compact
// layout, so no column that is read gets narrower than 200 px, and none of numbers than 120. One number, worked out
// from the page's own measures each time and never stored; the editor, readers and Check page all ask here (0013).
import { articleLook } from '../model/article.js';
import { isMetric } from '../model/block-words.js';
import { LEAST_PX, NUMBERS_PX } from '../ops/side-by-side.js';
import { SITE_BREAKPOINT } from './breakpoints.js';

/** @typedef {import('../model/types.js').Section} Section */

const COLS = 24, REM = 16;
// What three equal columns get. One the author made narrower keeps its share wherever such a row would stand.
const EQUAL = 6;
// A page's side padding and its canvas's, then a block's own, on both sides (page-css.js, dev-live-page.mjs).
const PAGE_PX = 2 * (12 + 8), BLOCK_PX = 2 * 12;
const GAPS = new Map([['token:gap.s', 8], ['token:gap.m', 16], ['token:gap.l', 24]]);
/** What a picture gets at most in the Compact layout of such a page, about its width in the Wide one. */
const CONTENT_PX = 600;
/** The canvas that holds it, and the room between the canvas's own edges, in rem. */
export const NARROW_PAGE = (CONTENT_PX + BLOCK_PX + 16) / REM, NARROW_ROOM = (CONTENT_PX + BLOCK_PX) / REM;

/** The most columns side by side on one row, and each row of three: its narrowest span and whether it is numbers.
 * @param {{ area: number[], number: boolean }[]} placed */
function rows(placed) {
  let most = 1;
  /** @type {{ span: number, number: boolean }[]} */ const threes = [];
  for (const { area: [row] } of placed) {
    const across = placed.filter(({ area: [top, , bottom] }) => top <= row && row < bottom)
      .sort((a, b) => a.area[1] - b.area[1]);
    /** @type {number[][]} */ const columns = [];
    for (const { area: [, left, , right] } of across) {
      const last = columns.at(-1);
      if (last && left < last[1]) last[1] = Math.max(last[1], right);
      else columns.push([left, right]);
    }
    most = Math.max(most, columns.length);
    if (columns.length === 3) threes.push({ span: Math.min(...columns.map(([left, right]) => right - left)),
      number: across.every(({ number }) => number) });
  }
  return { most, threes };
}

/** In rem, so larger text gets it sooner; 0 for a page with no such limit: one without the article look, without a row
 * of three, with a row of four or more, or whose columns are wide enough wherever Wide shows. Three uneven columns go
 * over where three equal ones do, never sooner: a wide window keeps what the author made.
 * @param {Section | null | undefined} section */
export function columnLimit(section) {
  const wide = section && articleLook(section) ? section.layout.frames?.wide : undefined;
  if (!wide?.places || wide.cols !== COLS) return 0;
  const { places } = wide;
  const { most, threes } = rows(section.blocks.flatMap((block) => {
    const area = Object.hasOwn(places, block?.id) ? places[block.id]?.area : undefined;
    return Array.isArray(area) && area.length === 4 && area[1] < area[3] ? [{ area, number: isMetric(block) }] : [];
  }));
  if (most !== 3) return 0;
  const gap = GAPS.get(section.layout.grid?.gap) ?? 16;
  const inset = section.variant === 'inset' ? 2 * 24 : 0;
  const px = Math.max(...threes.map(({ span: narrowest, number }) => {
    const span = Math.max(EQUAL, narrowest), least = number ? NUMBERS_PX : LEAST_PX;
    return (least + BLOCK_PX - (span - 1) * gap) * COLS / span + (COLS - 1) * gap + PAGE_PX + inset;
  }));
  return px > SITE_BREAKPOINT.px ? px / REM : 0;
}

/** The narrowest page at 16 px text that shows Wide, in px. @param {Section | null | undefined} section */
export const wideFrom = (section) => Math.max(SITE_BREAKPOINT.px, columnLimit(section) * REM);
