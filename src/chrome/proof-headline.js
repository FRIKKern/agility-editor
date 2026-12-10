// The words of a clean Web proof in the standalone shell: its headline, its layout line and the next step after a
// publish request. A layout can hold at every width while readers still miss the page's main heading; the headline
// says so instead of reading as fully clean.
import { isHeading, liveReaderBlock } from '../model/reader-words.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

export const CLEAN = 'Clean on Web';
export const CLEAN_WITH_GAPS = 'Clean on Web, with gaps';

/** The level the live page gives a heading block: its own, else 2, from 1 to 6. @param {Block} block */
const levelOf = ({ level }) => Math.min(6, Math.max(1, Math.round(typeof level === 'number' ? level : 2)));

/**
 * Whether readers lose the page's main heading: the draft has headings, and every heading at its top level is left
 * out of the live page (a bound field with no value yet, or no words).
 * @param {readonly Block[]} blocks @param {FieldTitles} [fields]
 */
export function losesMainHeading(blocks, fields) {
  const headings = blocks.filter(isHeading);
  if (!headings.length) return false;
  const top = Math.min(...headings.map(levelOf));
  return headings.every((block) => levelOf(block) !== top || !liveReaderBlock(block, fields));
}

/**
 * The headline of a passing proof: with gaps when readers lose the main heading or every block.
 * @param {readonly Block[]} blocks @param {FieldTitles | undefined} fields
 * @param {number} omitted the blocks the live page leaves out
 */
export function cleanHeadline(blocks, fields, omitted) {
  const empty = blocks.length > 0 && omitted >= blocks.length;
  return empty || losesMainHeading(blocks, fields) ? CLEAN_WITH_GAPS : CLEAN;
}

/** The layout line of a passing proof. @param {number} unfilled blocks left out until filled, so not measured */
export function layoutLine(unfilled) {
  const line = 'Layout holds at all 5 widths.';
  if (unfilled === 1) return `${line} 1 block is left out until it is filled, so it wasn't measured.`;
  if (unfilled > 1) return `${line} ${unfilled} blocks are left out until they are filled, so they weren't measured.`;
  return line;
}

/**
 * The layout line of a blocked proof, in the same words as a passing one: whether the live page holds the canvas's
 * layout at every width, else the widest shift and where, else how many widths were measured.
 * @param {number} widths the widths measured @param {number} shift the largest shift in px, rounded to show
 * @param {number} at its width @param {boolean} [over] whether the shift is over the limit, before rounding
 */
export function blockedLayoutLine(widths, shift, at, over = shift > 1) {
  if (widths < 5) return `Layout measured at only ${widths} of 5 widths.`;
  if (over) return `Layout shifts ${shift}px at ${at}px wide (limit 1px).`;
  return `Layout holds at all 5 widths.${shift ? ` Largest shift ${shift}px (limit 1px).` : ''}`;
}

/**
 * The next step after a publish request on the dev server. The editor only hands the request to the page that hosts
 * it; this server has no publish step, so nothing leaves the browser.
 * @param {string} rev
 */
export const publishNote = (rev) => `Revision ${rev} and its proof are ready to publish. `
  + 'The site that embeds this editor publishes it; this dev server doesn\'t, so nothing was sent.';
