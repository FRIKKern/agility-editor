// How Web draws a Hero (a heading, paragraph and action whose tone is 'lead', block-words.js) on the canvas and on
// /live alike: room above its title, a larger intro with room below it, and a larger primary button. The intro keeps
// the page's text colour: at its size the proof's AAA bar (7:1, judge.mjs) rules out the muted token in light. Its
// title is drawn larger only as the page's level-1 heading: below another heading it keeps its level's size, so it
// never looks like the page's lead when the outline says it is not. The button's fill is every action's (layout.css,
// LIVE_CSS); only its size changes, and a part with no link keeps no padding, so it never looks like a button it is
// not. Sizes are rem and the spacing unit; no colour of its own, no band and no image, so a Hero follows the theme in
// light and dark alike.
import { isLead } from '../model/block-words.js';

/** @typedef {import('../model/types.js').Block} Block */

const UNIT = 'var(--ui-spacing, 0.25rem)';
// The room is padding, not margin, so each part's block still fits its content (dev-live-layout.test.mjs).
const ROOM = `padding-block-start: calc(${UNIT}*4);`;
const TITLE = `font-size: 2.5rem; line-height: 1.15; font-weight: 700; text-wrap: balance; ${ROOM}`;
const INTRO = `font-size: 1.25rem; line-height: 1.5; padding-block-end: calc(${UNIT}*2);`;
const WORDS = 'font-size: 1.125rem; font-weight: 600;';
const BUTTON = `${WORDS} padding: calc(${UNIT}*3) calc(${UNIT}*6);`;

/** A Hero part's inline style, '' for any other block. `linked`: whether an action draws as a link (a button).
 * @param {Block} block @param {boolean} [linked] */
export function leadStyle(block, linked = true) {
  if (!isLead(block)) return '';
  if (block.type === 'heading') return block.level === 1 ? TITLE : ROOM;
  return block.type === 'paragraph' ? INTRO : linked ? BUTTON : WORDS;
}
