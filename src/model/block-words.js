// The parts of a callout and a quote that every surface draws, read in one place so Web, the live page and Terminal
// cannot drift: a callout's title above its body, a quote's text above its attribution. Email reads the same slots
// in its own renderer (mail-render.js); this module does not change it.
import { isRecord } from './binding.js';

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
  const slots = isRecord(block.slots) ? block.slots : {};
  return {
    title: callout ? words(block.title) : '',
    text: words(block.text) || words(block.content) || (callout ? words(slots.body) : ''),
    attribution: callout ? '' : words(block.attribution),
  };
}

/** How a quote's attribution reads below its text, on Web and Terminal alike. @param {string} name */
export const attributionLine = (name) => `— ${name}`;
