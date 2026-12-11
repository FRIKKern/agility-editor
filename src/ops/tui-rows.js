// The rows a Terminal pane draws, shared by the renderer (tui-render.js) and the frame check (tui-frame-check.js).
// Every row starts at one indent (INDENT), so text, a figure stand-in, a link's "→", list markers, form rows and a
// callout's "▌" share one left edge. A heading is underlined by its level, a mark of its own for each, so a jump from
// level 2 to 4 shows: "═" under level 1, "─" under level 2 (and a heading without a valid level), then "┄" dashes,
// "·" dots, "~" waves and "^" carets under levels 3 to 6. Focus is the pane's heavy border (`┏━┓`), so it takes no
// row of its own.
import { shortFieldTitle } from '../model/bound-display.js';
import { INDENT } from './tui-callout.js';
import { width, wrap } from './tui-cells.js';

/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

export { INDENT };
export const FIGURE = '[figure: ';
export const IMAGE = '[image: ';
/** @param {string} [type] */
export const mediaMarker = (type) => type === 'figure' || type === 'image' ? IMAGE : FIGURE;
/** A row of a figure's half-block art (tui-figure-art.js): its cells, nothing else. */
export const ART = /^▀+$/u;
export const DESTINATION = '→ ';
export const MEDIA = new Set(['figure', 'image', 'media', 'video', 'audio', 'embed']);
export const UNDERLINES = ['═', '─', '┄', '·', '~', '^'];

export const validCols = (/** @type {number} */ cols) => Number.isSafeInteger(cols) && cols >= 8;
export const validId = (/** @type {unknown} */ id) => typeof id === 'string' && id.trim().length > 0;

/** The badge rows of a bound pane: the field's title when the schema has one, else its key on one row.
 * @param {string} key @param {number} cols @param {FieldTitles} [fields] */
export function fieldRows(key, cols, fields) {
  const title = shortFieldTitle(key, fields);
  if (title === key) return [`[field:${key}]`];
  return hang(`[field: ${title}]`, cols);
}

/** Wrap a marker row so its continuation rows hang one indent in, all within `cols`.
 * @param {string} text @param {number} cols @param {string} [first] what the first row starts with */
export const hang = (text, cols, first = '') =>
  wrap(text, cols - INDENT.length).map((line, index) => (index ? INDENT : first) + line);

/** The rule under a heading's label rows, as wide as the widest of them. @param {unknown} level
 * @param {readonly string[]} rows */
export function headingRule(level, rows) {
  const glyph = Number.isInteger(level) ? UNDERLINES[/** @type {number} */ (level) - 1] ?? '─' : '─';
  return glyph.repeat(rows.reduce((most, row) => Math.max(most, width(row)), 0));
}
