import { isRecord } from '../model/binding.js';
import {
  actionWords, blockWords, cardWords, figureCaption, hasText, hasWordSource, headingWords, paragraphWords,
} from '../model/block-words.js';
import { typeName } from '../model/block-type-name.js';
import { formName } from '../model/form-words.js';
import { listOf } from '../model/list-items.js';

export { hasText };

const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });

/** Keep grapheme clusters intact. Reserve two cells for non-ASCII clusters to allow for wide glyphs. */
export function wrapTitle(/** @type {string} */ title, /** @type {number} */ cols) {
  const lines = [''];
  let used = 0;
  for (const { segment } of GRAPHEMES.segment(title)) {
    if (/^[\r\n]+$/.test(segment)) {
      lines.push('');
      used = 0;
      continue;
    }
    const glyph = segment.replace(/[\x00-\x1f\x7f-\x9f]/g, (control) =>
      control === '\t' ? '    ' : '\\x' + control.charCodeAt(0).toString(16).padStart(2, '0'));
    const cells = /^[ -~]+$/.test(glyph) ? glyph.length : 2;
    if (used + cells > cols) {
      lines.push('');
      used = 0;
    }
    lines[lines.length - 1] += glyph;
    used += cells;
  }
  return lines;
}

/** A divider's pane draws a rule, never the word "Divider": a reader sees a break between parts, as on Web. */
export const DIVIDER_RULE = '─'.repeat(20);

/** @param {import('../model/binding.js').BindingBlock} block @param {boolean} media */
export function blockTitle(block, media) {
  if (block.type === 'divider') return DIVIDER_RULE;
  if (block.type === 'form') return formName(block);
  const cards = cardWords(block);
  if (cards.length) return cards[0];
  if (block.type === 'figure' || block.type === 'image') {
    const caption = figureCaption(block);
    return hasText(caption) ? caption : '';
  }
  // A list draws its items below the pane's label (tui-list.js), so only a name of its own titles it.
  if (listOf(block)) return [block.label, block.title, block.name].find(hasText)?.trim() ?? '';
  const paragraph = paragraphWords(block);
  if (paragraph === '') return '';
  const parts = blockWords(block);
  const prose = parts && [parts.title, parts.text].find(hasText);
  if (prose) return prose;
  if (parts && (typeof block.text === 'string' || hasWordSource(block.content))) return '';

  const heading = block.type === 'heading' ? headingWords(block) : undefined;
  const actionLabel = ['link', 'button'].includes(block.type) ? block.label : undefined;
  const childCaption = isRecord(block.child) ? block.child.caption : undefined;
  const contentCaption = isRecord(block.content) ? block.content.caption : undefined;
  const caption = media ? [block.caption, childCaption, contentCaption, block.text].find(hasText) : undefined;
  const content = media ? undefined : block.content;
  const slotTitle = isRecord(block.slots) ? block.slots.title : undefined;
  const names = [block.label, block.title, block.name, slotTitle];
  if (block.type === 'action') {
    const label = actionWords(block);
    return hasText(label) ? label : [...names.slice(1), block.caption].find(hasText) ?? typeName(block.type);
  }
  const displayText = typeof heading === 'string' ? heading : paragraph ?? block.text;
  if (typeof displayText === 'string' && !hasText(displayText)) return [caption, ...names].find(hasText) ?? '';
  // A block with no words is named by its type ('Paragraph'), never by its id.
  const fallback = [...names, block.caption];
  return [heading, actionLabel, caption, displayText, content, ...fallback].find(hasText) ?? typeName(block.type);
}
