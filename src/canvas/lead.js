// How Web draws a Hero (a heading, paragraph and action whose tone is 'lead', block-words.js) on the canvas and on
// /live alike: room above its title, a larger intro with room below it, and a larger primary button. The intro keeps
// the page's text colour: at its size the proof's AAA bar (7:1, judge.mjs) rules out the muted token in light. Its
// title takes its level's size, so it never looks like the page's lead below another heading.
// A linked action gets extra padding. An action without a link stays plain. Both follow the page theme.
import { cleanWords, isLead } from '../model/block-words.js';
import { boundField } from '../model/bound-display.js';
import { isHeading } from '../model/reader-words.js';
import { NEUTRAL_TYPE } from './reader-type.js';
export { givenHeadings, readHeadings } from '../model/heading-sizes.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/heading-sizes.js').Headings} Headings */

/** Only a stored Hero has a separate introduction here. A field has already filled content.
 * @param {Block} block */
export function heroLines(block) {
  if (block.type !== 'hero') return;
  const binding = /** @type {import('../model/binding.js').FieldBinding} */ (block.binding);
  const { id, heading = binding ? undefined : block.title } = block;
  const title = cleanWords(heading);
  if (!title) return;
  if (binding !== undefined && (!boundField(block) || (binding?.mode ?? 'text') !== 'text')) return;
  const text = binding ? block.content : block.text ?? block.content;
  const intro = cleanWords(text);
  if (!intro || intro === title) return;
  const head = block.heading === undefined ? { id, type: 'hero', heading, level: block.level } : block;
  return { head, intro: { id, type: 'paragraph', text } };
}

const UNIT = 'var(--ui-spacing, 0.25rem)';
// The room is padding, not margin, so each part's block still fits its content (dev-live-layout.test.mjs).
const ROOM = `padding-block-start: calc(${UNIT}*4);`;
const TITLE = `line-height: 1.25; font-weight: 700; text-wrap: balance; ${ROOM}`;
const INTRO = `font-size: 1.25em; line-height: 1.5; padding-block-end: calc(${UNIT}*2);`;
const WORDS = 'font-size: 1.125rem; font-weight: 600;';
const BUTTON = `${WORDS} padding: calc(${UNIT}*3) calc(${UNIT}*6);`;

// At large text FIT_WORDS sizes headings against the canvas content box. The floors, container
// rates and neutral skin sizes each step by at least 1.1, so clamping preserves the hierarchy.
// Floors follow the article body in em, so even the widest reading size stays below H4.
// At 320px the grid unit is capped at 1.25vw to leave 256px for Welcome.
// Keep the skin declaration first for browsers without container units.
const LEVELS = /** @type {const} */ (['h1', 'h2', 'h3', 'h4']);
const FIT = {
  h1: '1.52em, 17cqi',
  h2: '1.38em, 15cqi',
  h3: '1.25em, 13.5cqi',
  h4: '1.125em, 12cqi',
};
const fit = (name, size) => `font-size: ${size}; font-size: clamp(${FIT[name]}, ${size});`;

/** The same sizes as rules for the published page, whose headings are its section's children (live-page.mjs).
 * @param {string} scope the section's selector */
export const headingFitCss = (scope) => LEVELS.map((name) =>
  `${scope} > ${name} { ${fit(name, `var(--agility-type-${name})`)} }`).join('\n');

/** A heading's level, 1 to 6, or undefined for a block that is no heading. @param {Block} block */
export function headingLevel(block) {
  if (!isHeading(block)) return;
  const raw = typeof block.level === 'number' ? block.level : 2;
  return Math.min(6, Math.max(1, Math.round(raw)));
}

const LINE = 'line-height: 1.18;';

/** What the app has set for a level, '' for nothing. @param {number} level 1 to 6 @param {Headings} [set] */
export function setStyle(level, set) {
  const { size, line } = set?.[`h${level}`] ?? {};
  return [line && `line-height: ${line};`, size && `font-size: ${size};`].filter(Boolean).join(' ');
}

/** A heading's style on the published page. What the app has set for its level (../model/heading-sizes.js) stands in
 * place of Agility's own, and isn't fitted to the page's width: the app has said how it follows that.
 * @param {Block} block @param {number} level 1 to 6 @param {Headings} [set] */
export function headingStyle(block, level, set) {
  const name = LEVELS[level - 1], fitted = name && !set?.[`h${level}`]?.size;
  return [leadStyle(block) || LINE, fitted && fit(name, `var(--agility-type-${name})`), setStyle(level, set)]
    .filter(Boolean).join(' ');
}

// The editor's canvas has what the app has set as tokens, since one canvas is drawn over and over, and copied to show
// where a block lands. Without them the look is Agility's own; revert-layer is what the style sheets say.
const token = (/** @type {number} */ level, /** @type {string} */ part) => `--agility-h${level}-${part}`;

/** A heading's style on the editor's canvas. @param {Block} block @param {number} level 1 to 6 */
export function canvasHeadingStyle(block, level) {
  const lead = leadStyle(block) || LINE, name = LEVELS[level - 1];
  const line = /line-height: ([\d.]+);/.exec(lead)?.[1] ?? 'revert-layer';
  const type = name && `var(--agility-type-${name}, ${NEUTRAL_TYPE[name]})`;
  return `${lead} line-height: var(${token(level, 'line')}, ${line}); ${name ? `${fit(name, type)} ` : ''}`
    + `font-size: var(${token(level, 'size')}, ${name ? `clamp(${FIT[name]}, ${type})` : 'revert-layer'});`;
}

/** Gives the editor's canvas, and the one beside it with test text, what the app has set. `vw` in it is the width of
 * the frame the author sees, which is on the same canvas (../chrome/canvas-fit.js).
 * @param {HTMLElement} editor @param {Headings} [set] */
export function setHeadings(editor, set = {}) {
  /** @type {NodeListOf<HTMLElement>} */
  const canvases = editor.querySelectorAll(':is([data-slot=agility-canvas], [data-slot=agility-stress-canvas])');
  for (const canvas of canvases) for (const [level, look] of Object.entries(set))
    for (const [part, value] of Object.entries(look))
      canvas.style.setProperty(`--agility-${level}-${part}`, String(value));
}

/** A Hero part's inline style, '' for any other block. `linked`: whether an action draws as a link (a button).
 * @param {Block} block @param {boolean} [linked] */
export function leadStyle(block, linked = true) {
  if (!isLead(block)) return '';
  if (block.type === 'heading') return block.level === 1 ? TITLE : ROOM;
  return block.type === 'paragraph' || block.type === 'rich-text' ? INTRO : linked ? BUTTON : WORDS;
}
