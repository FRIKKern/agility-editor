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

// At large text FIT_WORDS makes the canvas the container, so a heading steps down towards the
// body's size on a narrow page. At default text the page itself supplies the width (15cqi is
// already 48px at 320), leaving the skin in control. Keep an explicit size where cqi is unavailable.
const LEVELS = /** @type {const} */ (['h1', 'h2', 'h3', 'h4']);
const fit = (size) => `font-size: ${size}; font-size: clamp(1em, 15cqi, ${size});`;

/** The same sizes as rules for the published page, whose headings are its section's children (live-page.mjs).
 * @param {string} scope the section's selector */
export const headingFitCss = (scope) => LEVELS.map((name) =>
  `${scope} > ${name} { ${fit(`var(--agility-type-${name})`)} }`).join('\n');

/** @param {Block} block @param {number} level 1 to 6 @param {boolean} [embedded] */
export function headingStyle(block, level, embedded = false) {
  const lead = leadStyle(block), name = LEVELS[level - 1];
  if (!name) return lead;
  const fallback = embedded ? `, ${NEUTRAL_TYPE[name]}` : '';
  return `${lead} ${fit(`var(--agility-type-${name}${fallback})`)}`.trim();
}

/** A Hero part's inline style, '' for any other block. `linked`: whether an action draws as a link (a button).
 * @param {Block} block @param {boolean} [linked] */
export function leadStyle(block, linked = true) {
  if (!isLead(block)) return '';
  if (block.type === 'heading') return block.level === 1 ? TITLE : ROOM;
  return block.type === 'paragraph' ? INTRO : linked ? BUTTON : WORDS;
}
