// The parts of a callout and a quote that every surface draws, read in one place so Web, the live page and Terminal
// cannot drift: a callout's title above its body, a quote's text above its attribution. Email reads the same slots
// in its own renderer (mail-render.js); this module does not change it.
import { isRecord } from './binding.js';
import { richText } from './field-format.js';

/** @typedef {{ title: string, text: string, attribution: string }} BlockWords */

const words = (/** @type {unknown} */ value) => typeof value === 'string' && value.trim() ? value : '';

/**
 * A callout's or a quote's words, each '' when the block has none; null for any other block. A callout's body is its
 * `text`, else its `content`, else its `slots.body` (as Email reads it); a quote's is its `text`, else its `content`.
 * Pass the block as the surface shows it (`displayBlock`), so a bound body reads as its placeholder.
 * @param {unknown} block @returns {BlockWords | null}
 */
export function blockWords(block) {
  if (!isRecord(block) || (block.type !== 'callout' && block.type !== 'quote')) return null;
  const callout = block.type === 'callout';
  const key = bodyKey(block), slots = isRecord(block.slots) ? block.slots : {};
  return {
    title: callout ? words(block.title) : '',
    text: words(key === 'slots.body' ? slots.body : block[key]),
    attribution: callout ? '' : words(block.attribution),
  };
}

/**
 * Where `blockWords` reads a callout's or a quote's body from, so an edit writes back to the same place: `text`,
 * else `content`, else a callout's `slots.body`, whichever first has words; `text` when none has.
 * @param {Record<string, unknown>} block @returns {'text' | 'content' | 'slots.body'}
 */
export function bodyKey(block) {
  if (words(block.text)) return 'text';
  if (words(block.content)) return 'content';
  return block.type === 'callout' && isRecord(block.slots) && words(block.slots.body) ? 'slots.body' : 'text';
}

/** @param {unknown} value */
const structuredText = (value) => Array.isArray(value) || isRecord(value);

/** Whether a paragraph has formatting that a plain text editor cannot preserve.
 * @param {import('./types.js').Block | null | undefined} block */
export function isRichParagraph(block) {
  return block?.type === 'paragraph' && (structuredText(block.text) || structuredText(block.content));
}

/** The words a paragraph draws, preserving an explicitly empty string. @param {import('./types.js').Block} block */
export function paragraphWords(block) {
  if (block.type !== 'paragraph') return;
  for (const value of [block.text, block.content]) {
    if (typeof value === 'string') return value;
    if (structuredText(value)) return richText(value);
  }
}

/** How a quote's attribution reads below its text, on Web and Terminal alike. @param {string} name */
export const attributionLine = (name) => `— ${name}`;
