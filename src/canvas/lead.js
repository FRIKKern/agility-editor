// How Web draws a Hero (a heading, paragraph and action whose tone is 'lead', block-words.js) on the canvas and on
// /live alike: room above its title, a larger intro with room below it, and a larger primary button. The intro keeps
// the page's text colour: at its size the proof's AAA bar (7:1, judge.mjs) rules out the muted token in light. Its
// title takes its level's size, so it never looks like the page's lead below another heading.
// A linked action gets extra padding. An action without a link stays plain. Both follow the page theme.
import { isLead } from '../model/block-words.js';
import { NEUTRAL_TYPE } from './reader-type.js';

/** @typedef {import('../model/types.js').Block} Block */

const UNIT = 'var(--ui-spacing, 0.25rem)';
// The room is padding, not margin, so each part's block still fits its content (dev-live-layout.test.mjs).
const ROOM = `padding-block-start: calc(${UNIT}*4);`;
const TITLE = `line-height: 1.25; font-weight: 700; text-wrap: balance; ${ROOM}`;
const INTRO = `font-size: 1.25em; line-height: 1.5; padding-block-end: calc(${UNIT}*2);`;
const WORDS = 'font-size: 1.125rem; font-weight: 600;';
const BUTTON = `${WORDS} padding: calc(${UNIT}*3) calc(${UNIT}*6);`;

// At large text FIT_WORDS sizes headings against the canvas content box. The floors, container
// rates and neutral skin sizes each step by at least 1.1, so clamping preserves the hierarchy.
// Start at H4 and multiply by 1.1, rounding H1 up to five decimals so its serialized size
// still clears the ratio. At 320px the grid unit is capped at 1.25vw to leave 256px for Welcome.
// Keep the skin declaration first for browsers without container units.
const LEVELS = /** @type {const} */ (['h1', 'h2', 'h3', 'h4']);
const FIT = {
  h1: '1.49738rem, 17cqi',
  h2: '1.36125rem, 15cqi',
  h3: '1.2375rem, 13.5cqi',
  h4: '1.125rem, 12cqi',
};
const fit = (name, size) => `font-size: ${size}; font-size: clamp(${FIT[name]}, ${size});`;

/** The same sizes as rules for the published page, whose headings are its section's children (live-page.mjs).
 * @param {string} scope the section's selector */
export const headingFitCss = (scope) => LEVELS.map((name) =>
  `${scope} > ${name} { ${fit(name, `var(--agility-type-${name})`)} }`).join('\n');

/** @param {Block} block @param {number} level 1 to 6 @param {boolean} [embedded] */
export function headingStyle(block, level, embedded = false) {
  const lead = leadStyle(block) || 'line-height: 1.18; text-wrap: balance;';
  const name = LEVELS[level - 1];
  if (!name) return lead;
  const fallback = embedded ? `, ${NEUTRAL_TYPE[name]}` : '';
  return `${lead} ${fit(name, `var(--agility-type-${name}${fallback})`)}`.trim();
}

/** A Hero part's inline style, '' for any other block. `linked`: whether an action draws as a link (a button).
 * @param {Block} block @param {boolean} [linked] */
export function leadStyle(block, linked = true) {
  if (!isLead(block)) return '';
  if (block.type === 'heading') return block.level === 1 ? TITLE : ROOM;
  return block.type === 'paragraph' ? INTRO : linked ? BUTTON : WORDS;
}
