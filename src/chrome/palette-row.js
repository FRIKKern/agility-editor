// The words and the look of "+ Block" (block-palette.js): a search field over quiet rows, each a drawing, a name and a
// short line of words. The look is inline, so layout.css keeps its budget, and every colour is BarkUI's.

/** What a row says of its block. `category` and `also` only feed the filter. A block that isn't here, as one of an
 * app's own, shows its name alone. @type {Record<string, { category?: string, words?: string, also?: string }>} */
export const DETAILS = {
  heading: { category: 'Text', words: 'A title for a part of the page' },
  paragraph: { category: 'Text', words: 'Running text' },
  image: { category: 'Media', words: 'A picture with a caption' },
  quote: { category: 'Text', words: 'Quoted words and who said them' },
  action: { category: 'Links', words: 'A link styled as a button' },
  'two-columns': { category: 'Columns', words: 'Image, heading and text in each', also: 'picture beside' },
  'three-columns': { category: 'Columns', words: 'Image, heading and text in each', also: 'picture beside' },
  hero: { category: 'Introduction', words: 'Headline, opening text and a link', also: 'action' },
  'split-feature': { category: 'Media', words: 'Heading and text with an image', also: 'feature alongside picture' },
  'callout-card': { category: 'Highlights', words: 'One key detail on a card', also: 'attention' },
  'metric-strip': { category: 'Data', words: 'Three numbers, each with a label', also: 'columns short facts' },
  list: { category: 'Text', words: 'Short points with bullets', also: 'bulleted' },
  'form-group': { category: 'Forms', words: 'A form with a title and instructions', also: 'editable' },
};

const U = (/** @type {number} */ n) => `calc(var(--ui-spacing) * ${n})`;
const SMALL = 'font-size: 0.8125rem; font-weight: 400; line-height: 1.4';
// Quieter than a name, so the names come first, and about 5.5:1 on the page. On the chosen row's darker ground that
// would be under 4.5:1, so there the words are as dark as the name.
export const QUIET = 'var(--ui-muted-foreground)', PLAIN = 'var(--ui-foreground)';

export const LOOK = {
  panel: `padding-bottom: ${U(1)}`,
  head: `position: sticky; top: 0; z-index: 1; padding: ${U(3)} ${U(3)} ${U(1)}; background: var(--ui-background)`,
  status: `margin: ${U(2)} 0 0; padding-inline: ${U(2)}; ${SMALL}`,
  group: `padding-bottom: ${U(1)}`,
  heading: `margin: 0; padding: ${U(2)} ${U(5)} ${U(1)}; ${SMALL}; color: ${QUIET}`,
  list: `list-style: none; margin: 0; padding: 0 ${U(2)}`,
  // 44 px high for a finger: --row, in index.html.
  row: `display: flex; justify-content: flex-start; gap: ${U(3)}; width: 100%; min-width: 0; height: auto;`
    + ` min-height: calc(var(--ui-spacing) * var(--row, 9)); padding: ${U(1)} ${U(3)}; border: 0; clip-path: none;`
    + ` border-radius: ${U(1.75)}; background: none; outline-offset: -2px; font-size: 0.875rem; line-height: 1.4;`
    + ' text-align: start; white-space: normal',
  chosen: 'var(--bark-highlight, var(--ui-muted))',
  drawing: 'flex: none; width: 1rem; height: 1rem',
  // The words go under the name where they have no room beside it. Nothing is ever cut.
  text: `display: flex; flex-wrap: wrap; align-items: center; flex: 1; min-width: 0; column-gap: ${U(3)}`,
  name: 'min-width: min(6.75rem, 100%); overflow-wrap: anywhere; font-weight: 500',
  words: `flex: 1 1 13.5rem; min-width: 0; overflow-wrap: anywhere; ${SMALL}; color: ${QUIET}`,
};

/** @param {Document} doc @param {string} tag @param {string} look @param {string} [words] */
export function make(doc, tag, look, words = '') {
  const node = doc.createElement(tag);
  node.style.cssText = look;
  node.textContent = words;
  return node;
}
