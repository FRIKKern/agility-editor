// The widths View offers, and the layout each of them shows.
import { frameAt } from './canvas-fit.js';

/** The bar's widths, in its order. */
export const VIEWPORT_WIDTHS = Object.freeze([375, 430, 768, 1280, 1440]);
export const FRAME_WIDTHS = new Map([['compact', 375], ['wide', 1280]]);

/**
 * The frame a preview width selects at 16 px text, or null when the width is not one of the bar's.
 * @param {unknown} width
 * @returns {import('../geometry/breakpoints.js').FrameName | null}
 */
export function frameForWidth(width) {
  return VIEWPORT_WIDTHS.some((known) => known === width) ? frameAt(/** @type {number} */ (width)) : null;
}
