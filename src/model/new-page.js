// The page a new author gets: a title and a text, both empty, and nothing else. The editor draws "Title" and "Start
// writing" where the words will stand (../canvas/sample-words.js). They are never in the page, so no reader, email,
// copy or check can get them, and an emptied title shows its word again by the same rule.
import { articleLook } from './article.js';
import { hasText, headingWords, paragraphWords } from './block-words.js';

/** @typedef {import('./types.js').Block} Block */
/** @typedef {import('./types.js').Section} Section */

export const TITLE = 'Title', START = 'Start writing';
/** Why a page without a title can't be published: the one place that says so. */
export const TITLE_FIRST = 'Write a title first';

/** @returns {Section} */
export function createNewPage() {
  return /** @type {Section} */ ({
    type: 'section', id: 's1',
    blocks: [{ type: 'heading', id: 'h1', level: 1, heading: '' }, { type: 'paragraph', id: 'p1', text: '' }],
    layout: {
      mode: 'place', article: true, compactOrder: 'article', relations: [],
      grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: {
        wide: { cols: 24, ref: true, places: { h1: { area: [1, 5, 4, 21] }, p1: { area: [4, 5, 6, 21] } } },
        compact: { cols: 8, pin: { by: 'owner', reason: 'Stack the blocks in reading order.' },
          places: { h1: { area: [1, 1, 3, 9] }, p1: { area: [3, 1, 6, 9] } } },
      },
    },
  });
}

/** Plain words that aren't there. Rich words, and words from a document field, are not the author's to write here.
 * @param {Block} block @param {unknown} words */
const unwritten = (block, words) =>
  block.binding == null && (words == null || typeof words === 'string') && !hasText(words);

/** The page's title: its first heading at level 1. @param {Section | null | undefined} section */
export const titleOf = (section) => section?.blocks?.find((block) => block?.type === 'heading' && block.level === 1);
const noTitle = (/** @type {Block | undefined} */ title) => Boolean(title) && unwritten(title, headingWords(title));
/** The text right below the title. @param {Section} section */
function firstText(section) {
  const next = section.blocks[section.blocks.indexOf(/** @type {Block} */ (titleOf(section))) + 1];
  return next?.type === 'paragraph' ? next : undefined;
}
const noText = (/** @type {Block | undefined} */ text) => Boolean(text) && unwritten(text, paragraphWords(text));

/** The word drawn where block `id` has none: '' for any block that isn't an article's title or its first text.
 * @param {Section | null | undefined} section @param {string | undefined} id */
export function sampleOf(section, id) {
  if (!section || !id || !articleLook(section)) return '';
  const title = titleOf(section);
  if (!title) return '';
  if (title.id === id) return noTitle(title) ? TITLE : '';
  const text = firstText(section);
  return text?.id === id && noText(text) ? START : '';
}

/** The same word for a text that may be left empty, also while it has words: the title, and the text below it when it
 * is empty already or there is nothing else on the page. Any other text gets its words back, or goes.
 * @param {Section} section @param {string} id */
export function mayBeEmpty(section, id) {
  const shown = sampleOf(section, id);
  if (shown || !articleLook(section)) return shown;
  const title = titleOf(section);
  if (!title) return '';
  if (title.id === id) return title.binding == null ? TITLE : '';
  const text = firstText(section);
  return text?.id === id && text.binding == null && section.blocks.length === 2 ? START : '';
}

/** Whether nothing is written on the page yet, or nothing any more. @param {Section | null | undefined} section */
export const isBlankPage = (section) => Boolean(section?.blocks?.length)
  && section.blocks.every(({ id }) => sampleOf(section, id) !== '');

/** What must be done before the page can be published, or ''. @param {Section | null | undefined} section */
export const titleFirst = (section) => noTitle(titleOf(section)) ? TITLE_FIRST : '';
