// Shared readers for a callout's title and body and a quote's text and attribution.
import { isRecord } from './binding.js';
import { richText } from './rich-text.js';

/** @typedef {{ title: string, text: string, attribution: string }} BlockWords */

/** @typedef {import('./types.js').Block} Block */

// RegExp's exec and Reflect.apply, taken once, so a page's RegExp.prototype.exec cannot decide what is visible.
const apply = Reflect.apply;
const execRegExp = RegExp.prototype.exec;
const VISIBLE = /[^\s\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}\p{Mark}\u2800]/u;

/** Whether a string contains visible text. @param {unknown} value @returns {value is string} */
export function hasText(value) {
  return typeof value === 'string' && apply(execRegExp, VISIBLE, [value]) !== null;
}

/** Clean plain editable words, keeping paragraph breaks when requested. @param {unknown} value */
export function cleanWords(value, multiline = false) {
  if (!hasText(value)) return '';
  const text = value.replace(/\p{Bidi_Control}/gu, '');
  if (multiline) return text.replace(/\r\n?/g, '\n').replace(/(?:(?!\n)\p{Cc})+/gu, ' ').trim();
  return text.replace(/[\s\p{Cc}]+/gu, ' ').trim();
}

const words = (/** @type {unknown} */ value) => typeof value === 'string' && value.trim() ? value : '';

/** A callout's title, '' unless it is a string with visible words: one rule for Web, Email and Terminal.
 * @param {unknown} value */
export const titleWords = (value) => hasText(value) ? value : '';

/** A metric: a callout whose `tone` is 'metric', its title a figure drawn large over its body, a short label.
 * @param {unknown} block */
export const isMetric = (block) => isRecord(block) && block.type === 'callout' && block.tone === 'metric';

/** A Hero's part: a heading, paragraph or action whose `tone` is 'lead', drawn as the page's lead on every surface.
 * @param {unknown} block */
export const isLead = (block) => isRecord(block) && block.tone === 'lead'
  && ['heading', 'paragraph', 'action'].includes(String(block.type));

/**
 * A callout's or a quote's words, each '' when the block has none; null for any other block. A callout's body is plain
 * words from its `text`, else from its `content`, else its `slots.body`. A quote has the same order without the slot.
 * Pass the block as the surface shows it (`displayBlock`), so a bound body reads as its placeholder.
 * @param {unknown} block @returns {BlockWords | null}
 */
export function blockWords(block) {
  if (!isRecord(block) || (block.type !== 'callout' && block.type !== 'quote')) return null;
  const callout = block.type === 'callout';
  return {
    title: callout ? titleWords(block.title) : '',
    text: readBody(block).text,
    attribution: callout ? '' : words(block.attribution),
  };
}

/**
 * Where `blockWords` reads a callout's or a quote's body from, so an edit writes back to the same place: `text`,
 * else `content`, else a callout's `slots.body`, whichever first has words; `text` when none has.
 * @param {Record<string, unknown>} block @returns {'text' | 'content' | 'slots.body'}
 */
export function bodyKey(block) {
  return readBody(block).key;
}

/** @param {Record<string, unknown>} block @returns {{ key: 'text' | 'content' | 'slots.body', text: string }} */
function readBody(block) {
  const text = words(readWords(block.text));
  if (text) return { key: 'text', text };
  const content = words(readWords(block.content));
  if (content) return { key: 'content', text: content };
  const slot = block.type === 'callout' && isRecord(block.slots) ? words(block.slots.body) : '';
  return slot ? { key: 'slots.body', text: slot } : { key: 'text', text: '' };
}

/** @param {unknown} value */
const structuredText = (value) => Array.isArray(value) || isRecord(value);

/** Whether the displayed callout or quote body uses rich content. @param {Block | null | undefined} block */
export function isRichBody(block) {
  if (block?.type !== 'callout' && block?.type !== 'quote') return false;
  const { key } = readBody(block);
  return key !== 'slots.body' && structuredText(block[key]);
}

/** A supplied text string or rich content, even when empty. @param {unknown} value */
export const hasWordSource = (value) => typeof value === 'string' || structuredText(value);

/** @param {unknown} value */
function readWords(value) {
  if (typeof value === 'string') return value;
  if (structuredText(value)) return richText(value);
}

/** @param {Block | null | undefined} block */
function paragraphSource(block) {
  if (block?.type === 'paragraph') return [block.text, block.content].find(hasWordSource);
}

/** Whether the displayed paragraph uses rich content. @param {Block | null | undefined} block */
export function isRichParagraph(block) {
  return structuredText(paragraphSource(block));
}

/** The words a paragraph draws, preserving an explicitly empty string. @param {Block} block */
export function paragraphWords(block) {
  return readWords(paragraphSource(block));
}

/** A heading's authored words, with the fallbacks earlier drafts used. @param {Record<string, unknown>} block */
export function headingWords({ heading, text, content }) {
  return heading ?? text ?? content;
}

/** An Action's words, sharing the inspector's legacy text slot. @param {Record<string, unknown>} block */
export function actionWords({ text, label }) {
  return typeof text === 'string' ? text : label;
}

/** Authored titles and bodies in a card collection, in reading order. @param {unknown} block */
export function cardWords(block) {
  if (!isRecord(block) || block.type !== 'cards') return [];
  const items = [
    ...(isRecord(block.slots) ? [{ slots: block.slots }] : []),
    ...(Array.isArray(block.items) ? block.items : []),
  ];
  return items.filter(isRecord).flatMap(({ title, text, body, content, slots }) => {
    const card = isRecord(slots) ? slots : {};
    return [title ?? card.title, text ?? body ?? content ?? card.body]
      .map((value) => richText(value).trim()).filter(hasText);
  });
}

/** The figure caption shared by Web and Terminal. @param {Block} block */
export function figureCaption(block) {
  const caption = block.caption ?? block.text;
  if (caption != null) return String(caption);
  return [block.label, block.title, block.name].find(hasText)?.trim();
}

/** How a quote's attribution reads below its text, on Web and Terminal alike. @param {string} name */
export const attributionLine = (name) => `— ${name}`;
