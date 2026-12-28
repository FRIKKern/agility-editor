// The page a new author gets: a title and a text, both empty, and nothing else. The editor draws "Title" and "Start
// writing" where the words will stand (../canvas/sample-words.js). They are never in the page, so no reader, email,
// copy or check can get them, and an emptied title shows its word again by the same rule.
import { articleLook } from './article.js';
import { emptyReaderBlock } from './reader-words.js';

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

/** Formatted words, also none, or anything else that isn't plain text: it can't be written on the canvas, and what is
 * stored there must not be hidden behind a sample word. @param {unknown} value */
const odd = (value) => value != null && typeof value !== 'string';
/** Whether nothing is written in a block: a reader would see nothing there, whichever of its fields an older page keeps
 * its words in, and the author can write there. Words from a document field are written elsewhere.
 * @param {Block} block */
const unwritten = (block) => block.binding == null && !odd(block.heading) && !odd(block.text) && !odd(block.content)
  && emptyReaderBlock(block);

/** Whether a reader would see nothing once the words in `field` are taken away. @param {Block} block
 * @param {'heading' | 'text'} field */
const emptied = (block, field) => typeof block[field] === 'string' && unwritten({ ...block, [field]: '' });

/** The page's title: its first heading at level 1. @param {Section | null | undefined} section */
export const titleOf = (section) => section?.blocks?.find((block) => block?.type === 'heading' && block.level === 1);
/** The text right below the title. @param {Section} section @param {Block} title */
function firstText(section, title) {
  const next = section.blocks[section.blocks.indexOf(title) + 1];
  return next?.type === 'paragraph' ? next : undefined;
}

/** The word drawn where block `id` has none: "Title" for the page's title, and in an article "Start writing" for the
 * text right below it. '' for every other block, and for one with words.
 * @param {Section | null | undefined} section @param {string | undefined} id */
export function sampleOf(section, id) {
  const title = titleOf(section);
  if (!section || !title || !id) return '';
  if (title.id === id) return unwritten(title) ? TITLE : '';
  const text = articleLook(section) ? firstText(section, title) : undefined;
  return text?.id === id && unwritten(text) ? START : '';
}

/** The same word for a text that may be left empty, also while it has words: an article's title, and the text below it
 * when there is nothing else on the page. Any other text gets its words back, or goes.
 * @param {Section} section @param {string} id */
export function mayBeEmpty(section, id) {
  const shown = sampleOf(section, id), title = titleOf(section);
  if (shown || !title || !articleLook(section)) return shown;
  if (title.id === id) return emptied(title, 'heading') ? TITLE : '';
  const text = firstText(section, title);
  return text?.id === id && section.blocks.length === 2 && emptied(text, 'text') ? START : '';
}

/** Whether nothing is written on the page yet, or nothing any more. @param {Section | null | undefined} section */
export const isBlankPage = (section) => Boolean(section?.blocks?.length)
  && section.blocks.every(({ id }) => sampleOf(section, id) !== '');

/** The block `titleFirst` asks words of. A page without a heading at level 1 may have a title at another level, by a
 * change of the level. @param {Section | null | undefined} section */
export const titleAsked = (section) => titleOf(section) ?? section?.blocks?.find((block) => block?.type === 'heading');

/** What must be done before the page can be published, or ''. @param {Section | null | undefined} section */
export function titleFirst(section) {
  const title = titleAsked(section);
  return title && unwritten(title) ? TITLE_FIRST : '';
}
