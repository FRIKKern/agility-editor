import { escape } from './mail-markup.js';
import { PREHEADER_SPACER, PREHEADER_STYLE } from './mail-preheader.js';

const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });

/** @param {string} text @param {number} limit */
export function budget(text, limit) {
  let sourceGraphemes = 0;
  let end = text.length;
  for (const { index } of GRAPHEMES.segment(text)) {
    if (sourceGraphemes === limit) end = index;
    sourceGraphemes++;
  }
  return { text: text.slice(0, end), graphemes: Math.min(sourceGraphemes, limit), sourceGraphemes, limit };
}

/** @param {number} count */
export function spacer(count) {
  return { count, placement: /** @type {const} */ ('after-preheader') };
}

/** The hidden preheader that opens a message (mail-preheader.js): the text, escaped, then `count` spacers. With no
 * text the spacers alone keep the inbox from previewing the body's first words, which repeat the subject.
 * @param {string} text @param {number} count */
export function preheaderHtml(text, count) {
  return `<div style="${PREHEADER_STYLE}" dir="auto">${escape(text)}${PREHEADER_SPACER.repeat(count)}</div>`;
}
