import { canvasLabel } from './block-name.js';
import { blockWords, cardWords, cleanWords, hasText, headingWords as authoredHeadingWords, paragraphWords }
  from './block-words.js';
import { boundField, displayBlock, readerGap, shortFieldTitle } from './bound-display.js';
import { listOf } from './list-items.js';
import { fieldGone, goneWords } from './missing-field.js';
import { shortLabel } from './short-label.js';

/** @typedef {import('./types.js').Block} Block */

export const EMPTY_READER_COPY = 'This page has nothing to show yet.';

/** @param {Record<string, unknown>} section */
export const readerSectionTitle = ({ title, heading }) => cleanWords(title) || cleanWords(heading);

/** @param {Block} block */
export const isAction = ({ type }) => ['action', 'button', 'link'].includes(type);

/** @param {Block} block */
export const isHeading = (block) => !isAction(block) && (block.type === 'heading' || typeof block.heading === 'string');

/** @param {Block} block */
export const headingWords = (block) => authoredHeadingWords(block) ?? canvasLabel(block, '');

/** @param {Block} block */
export const actionWords = (block) => typeof block.text === 'string' ? block.text : canvasLabel(block, '');

/** Whether a text block has nothing to draw for a reader. A canvas label can still name its layer.
 * @param {Block} block */
export function emptyReaderBlock(block) {
  if (isHeading(block)) return !hasText(headingWords(block));
  if (isAction(block)) return !hasText(actionWords(block));
  const list = listOf(block);
  if (list) return list.items.length === 0;
  const prose = blockWords(block);
  if (prose) return !Object.values(prose).some(hasText);
  if (block.type === 'cards' && cardWords(block).length) return false;
  if (['paragraph', 'list', 'cards', 'custom'].includes(block.type)) {
    const words = paragraphWords(block) ?? [block.text, block.content].find((value) => typeof value === 'string');
    return !hasText(words ?? canvasLabel(block, ''));
  }
  return false;
}

/** The block the live page and its proof draw, or undefined for a cell readers will see as empty.
 * @param {Block} block @param {import('./bound-display.js').FieldTitles} [fields] */
export function liveReaderBlock(block, fields) {
  if (block.type === 'video' || readerGap(block, {}, fields).message) return;
  const shown = displayBlock(block, {}, fields);
  if (!emptyReaderBlock(shown)) return shown;
}

/** The page's first words, cut short, for a tab title when it has no heading and no title.
 * @param {(Block | undefined)[]} shown */
export const firstWords = (shown) =>
  shortLabel(shown.map((block) => block && cleanWords(canvasLabel(block, ''))).find(Boolean) ?? '');

/** An address without its scheme, `www.` or closing slash. @param {string} url */
const bare = (url) => url.trim().replace(/^(?:https?:\/\/|mailto:|tel:)/i, '').replace(/^www\./i, '')
  .replace(/\/$/, '');

/** Whether a link's words are its own address. @param {string} words @param {string} href */
export const wordsAreAddress = (words, href) => !!href && bare(words).toLowerCase() === bare(href).toLowerCase();

/** How a link whose words are its own address is read out: its label, title or name with its address bare, else
 * the bare address. '' for any other link, which its words name. @param {Block} block @param {string} words
 * @param {string} href */
export function addressLinkName(block, words, href) {
  if (!wordsAreAddress(words, href)) return '';
  const own = ['label', 'title', 'name'].map((key) => cleanWords(block[key]))
    .find((name) => name && !wordsAreAddress(name, href));
  const short = bare(href);
  return own ? `${own}, ${short}` : short === words.trim() ? '' : short;
}

/** Where a link goes, as paper prints it after its words: '' for a place on this page or a link whose words are its
 * address. A path on this site starts from the page's address when that is known.
 * @param {string} words @param {string} href @param {unknown} pageUrl */
export function printedAddress(words, href, pageUrl) {
  if (!href || href.startsWith('#') || wordsAreAddress(words, href)) return '';
  if (href.startsWith('/') && typeof pageUrl === 'string' && URL.canParse(href, pageUrl)) {
    return new URL(href, pageUrl).href;
  }
  return href.replace(/^(?:mailto|tel):/i, '');
}

/** Proof's warning when readers miss a heading filled from `field`, `what` saying what that costs them. A field the
 * list lacks is named in quotes, as Block content names it.
 * @param {string} field @param {import('./bound-display.js').FieldTitles | undefined} fields @param {string} what */
function missedHeading(field, fields, what) {
  const fix = `${what}. Give it a fallback.`;
  return fieldGone(field, fields) ? `${goneWords(field, 'A heading')} ${fix[0].toUpperCase()}${fix.slice(1)}`
    : `${shortFieldTitle(field, fields)} has no value yet, so ${fix}`;
}

/** Proof's warning when a heading readers miss leaves a gap in their levels, `jump` the gap ("jump from level 1 to
 * level 3"). @param {string} field @param {import('./bound-display.js').FieldTitles | undefined} fields
 * @param {string} jump */
export const headingGapWarning = (field, fields, jump) => missedHeading(field, fields, `readers’ headings ${jump}`);

/** Proof's warning when the page has headings and readers get none of them, though they get other blocks: no later
 * heading skips a level, so the gap warning never says it. It names the first heading's field, or its blank words.
 * With every block left out, the empty page's note says it all. @param {Block[]} blocks
 * @param {import('./bound-display.js').FieldTitles | undefined} fields @returns {string[]} */
export function noHeadingWarnings(blocks, fields) {
  const first = blocks.find(isHeading);
  const shown = blocks.filter((block) => liveReaderBlock(block, fields));
  if (!first || !shown.length || shown.some(isHeading)) return [];
  const field = boundField(first), none = 'the live page has no heading';
  return [field ? missedHeading(field, fields, none) : `The heading has no words yet, so ${none}. Give it words.`];
}
