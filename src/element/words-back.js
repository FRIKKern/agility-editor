// Undo of a block's first words, first picture or first alt text, under contract 0.2. There a patch is merged into the
// block, so it can't take a key away. In the few shapes where that is proven to give back what stood there, the Undo
// writes those words instead, or an empty address with empty words beside it, or an empty alt text.
import { canvasLabel } from '../model/block-name.js';
import { hasText } from '../model/block-words.js';

/** @typedef {import('../model/types.js').Section} Section */

/** All that is allowed: the block, the text that has no key yet, and the one key that holds the block's words. Those
 * words are what Undo writes. A picture must have no words for a caption anywhere, and its Undo writes an empty one.
 * A `name` changes only in the step that writes those first words, so two Undos can't leave changed words behind. A
 * `label` and a `title` can be changed (the `patch` spelling takes both), so first words over those are refused.
 * @type {[type: string, key: string, older?: string][]} */
const ALLOWED = [
  ['figure', 'caption'],
  ['image', 'caption'],
  ['heading', 'heading', 'name'],
  ['paragraph', 'text', 'name'],
];
/** Where a page may hold a block's words. A picture's alt text isn't here: no caption is read from it. */
const WORDS = ['heading', 'text', 'content', 'label', 'title', 'name', 'caption', 'description', 'body', 'badge',
  'items', 'slots', 'child', 'media', 'binding'];

/** The first picture in an empty Image block, which is also allowed. The block has no address, or the empty one an Undo
 * wrote, and of `WORDS`, where an older picture would be too, it has a plain caption at most. Its Undo writes an empty
 * address, drawn as none, and the same for a first alt text or caption that comes with it. Without a picture an empty
 * alt text is drawn as none, and an empty caption as after the Undo of a first caption alone.
 * @param {any} block @param {string} held @param {Record<string, unknown>} set */
const firstPicture = (block, held, set) => (block.type === 'figure' || block.type === 'image')
  && (block.src === undefined || block.src === '') && hasText(set.src)
  && (!held || held === 'caption' && typeof block.caption === 'string');

/** A picture's first alt text, which is also allowed. Its Undo writes an empty one, drawn as none everywhere. A picture
 * with an older key that can hold an alt text is refused: an empty one here would hide that.
 * @param {any} block @param {Record<string, unknown>} set */
const firstAlt = (block, set) => (block.type === 'figure' || block.type === 'image') && hasText(block.src)
  && block.alt === undefined && typeof set.alt === 'string'
  && ['child', 'content', 'binding'].every((key) => block[key] === undefined);

/** The section with those words in the text that `set` is the first to write, or with an empty address before its first
 * picture. Null when it isn't one of these: then the step is refused, because its Undo can't be sent.
 * @param {Section} section @param {{ id: string, set: Record<string, unknown> }} op @returns {Section | null} */
export function withShownWords(section, { id, set }) {
  const block = /** @type {any} */ (section.blocks.find((each) => each.id === id));
  const held = WORDS.filter((key) => block[key] !== undefined).join();
  const back = (/** @type {Record<string, unknown>} */ words) => (
    { ...section, blocks: section.blocks.map((each) => each === block ? { ...block, ...words } : each) });
  if (firstPicture(block, held, set)) {
    const first = ['alt', 'caption'].filter((key) => block[key] === undefined && typeof set[key] === 'string');
    return back({ src: '', ...Object.fromEntries(first.map((key) => [key, ''])) });
  }
  const alt = firstAlt(block, set) ? { alt: '' } : null;
  const found = ALLOWED.find(([type, key, older = '']) => type === block.type && typeof set[key] === 'string'
    && held === older && (!older || hasText(block[older])));
  if (!found) return alt && back(alt);
  return back({ ...alt, [found[1]]: found[2] ? canvasLabel(block, '') : '' });
}
