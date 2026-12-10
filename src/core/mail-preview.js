import { actionWords, blockWords, headingWords } from '../model/block-words.js';
import { boundField, noValueText } from '../model/bound-display.js';
import { isDataRecord } from '../model/intent.js';
import { listLines, listOf } from '../model/list-items.js';
import { isPageTopLink, mailPageTopSectionId } from '../ops/mail-render.js';
import { transformWebToMail } from '../ops/mail-transform.js';

/** @typedef {ReturnType<typeof transformWebToMail>} Mail */
/** @typedef {import('../ops/mail-transform.js').BindingContext} BindingContext */
/** @typedef {import('../ops/mail-transform.js').MailNode} MailNode */
/** @typedef {{ text: string, source: 'explicit' | 'body' | 'none', hiddenPadding: boolean, blockId?: string }} Lead */

const DESKTOP_WIDTH = 600;
const MOBILE_WIDTH = 375;
const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const PAD_CHAR = /[\s\u034f\u00ad\u200b\u200c\u2060]/u;
const PAD_MARK = /[\u034f\u00ad\u200b\u200c\u2060\ufeff]|[\u00a0\u2007]{2}/u;

const record = (/** @type {unknown} */ value) => isDataRecord(value) ? value : {};

/** @param {string} text */
function paddingStart(text) {
  let end = text.length;
  while (end > 0 && PAD_CHAR.test(text[end - 1])) end--;
  return end;
}

/** Read display text from scalar values, PortableDoc blocks, and inline runs.
 * @param {unknown} value @returns {string}
 */
function plainText(value) {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(plainText).join('');
  if (!isDataRecord(value)) return '';
  if (Array.isArray(value.blocks)) return value.blocks.map(plainText).join(' ');
  if (value.type === 'doc' && Array.isArray(value.content)) return value.content.map(plainText).join(' ');
  return plainText(value.text ?? value.content);
}

/** Trim mail padding at the tail while preserving joiners and spacing inside graphemes.
 * @param {unknown} value
 */
function readableText(value) {
  const raw = plainText(value);
  const text = raw.slice(0, paddingStart(raw)).replace(/[\s\p{Cc}]+/gu, ' ').trim();
  return /[^\s\p{Default_Ignorable_Code_Point}]/u.test(text) ? text : '';
}

/** @param {...unknown} values */
function firstText(...values) {
  for (const value of values) {
    const text = readableText(value);
    if (text) return text;
  }
  return '';
}

/** @param {MailNode} node */
function boundTextValue({ sourceType, content, boundFields }) {
  const binding = record(content.binding);
  const field = binding.field === undefined && sourceType === 'field-bound'
    ? boundFields[0] : boundFields.find(({ field }) => field.name === binding.field);
  if (field?.field.type === 'url' || field?.field.type === 'image') return;
  return (field?.placeholder ? undefined : field?.value) ?? binding.fallback;
}

/** @param {Record<string, unknown>} content @param {string | undefined} sectionId @param {unknown} [value] */
function cardText(content, sectionId, value) {
  const slots = record(content.slots);
  const media = record(content.media ?? slots.media);
  const action = record(content.action ?? slots.action);
  return firstText(value ?? content.heading ?? content.title ?? slots.title,
    content.text ?? content.body ?? content.content ?? slots.body, media.caption,
    isPageTopLink(action.href, sectionId) ? undefined : action.label);
}

/** Give the snippet visible content in the same order as the mail stack.
 * @param {MailNode} node @param {string | undefined} sectionId */
function nodeText(node, sectionId) {
  const { content, sourceType, fallback } = node;
  const value = boundTextValue(node);
  switch (sourceType) {
    case 'heading': return readableText(value ?? headingWords(content) ?? content.label);
    case 'hero': return cardText(content, sectionId, value);
    case 'cards':
      return Array.isArray(content.items)
        ? content.items.map((item) => cardText(record(item), sectionId)).find(Boolean) ?? ''
        : cardText(content, sectionId, value);
    case 'figure':
    case 'image': return readableText(content.caption ?? record(content.child).caption ?? fallback?.caption);
    case 'action':
    case 'link':
    case 'button': {
      const binding = record(content.binding ?? record(content.child).binding);
      const field = node.boundFields.find(({ field }) => field.name === binding.field);
      const value = (field?.placeholder ? undefined : field?.value) ?? binding.fallback;
      const name = boundField(content);
      if (name && value == null) return noValueText(name, field && [field.field]);
      const label = sourceType === 'action' ? actionWords(content) : content.label ?? content.text;
      return isPageTopLink(value ?? content.href, sectionId) ? '' : readableText(label);
    }
    case 'list': {
      const list = listOf({ ...content, type: 'list' });
      return list ? firstText(...listLines(list).map(({ text }) => text)) : readableText(value ?? content.text);
    }
    case 'callout': {
      const { title, text } = blockWords({ ...content, type: sourceType });
      return firstText(title, value ?? text);
    }
    case 'quote': return firstText(value ?? content.text ?? content.content, content.attribution);
    case 'field-bound': return readableText(value ?? content.text ?? content.content);
    default: return firstText(content.title, value ?? content.text ?? content.content ?? record(content.slots).body);
  }
}

/** @param {Mail} mail @returns {Lead} */
function extractPreheader({ id, sectionData, chunks }) {
  const authored = sectionData.preheader ?? '';
  if (typeof authored !== 'string') throw new TypeError('mail preheader must be a string');
  const hiddenPadding = PAD_MARK.test(authored.slice(paddingStart(authored)));
  const explicit = readableText(authored);
  if (explicit) return { text: explicit, source: 'explicit', hiddenPadding };
  const nodes = chunks.flatMap((chunk) => chunk.nodes);
  const sectionId = mailPageTopSectionId(nodes, id);
  for (const node of nodes) {
    const text = nodeText(node, sectionId);
    if (text) return { text, source: 'body', blockId: node.id, hiddenPadding };
  }
  return { text: '', source: 'none', hiddenPadding };
}

/** The ellipsis uses one display character. A short snippet may leave room for inbox continuation.
 * @param {string} text @param {number} limit
 */
function snippet(text, limit) {
  const characters = [];
  for (const { segment } of GRAPHEMES.segment(text)) {
    if (characters.length === limit) {
      return { text: characters.slice(0, -1).join('').trimEnd() + '…', limit, truncated: true, unusedCharacters: 0 };
    }
    characters.push(segment);
  }
  return { text, limit, truncated: false, unusedCharacters: limit - characters.length };
}

/** @param {Mail} mail @param {Lead} lead @param {number} width @param {number} limit */
function sheet(mail, lead, width, limit) {
  return {
    kind: /** @type {const} */ ('sheet'), width, columns: mail.columns, collapsed: width === MOBILE_WIDTH,
    chunks: mail.chunks.map(({ nodes, ...group }) => ({ ...group, blockIds: nodes.map(({ id }) => id) })),
    snippet: snippet(lead.text, limit),
  };
}

/**
 * Plan both Tier-1 mail sheets from a Web section. Preheader text comes from the section's authored `preheader`
 * or the first readable mail block. The per-sheet inbox limits are estimates in graphemes.
 * `hiddenPadding` records a padding suffix on the authored value, including when the snippet falls back to body copy.
 * Stage 2 references the matching Web frames and carries visual intent for a side-by-side comparison.
 * @param {unknown} section @param {BindingContext} [context]
 */
export function planMailPreview(section, context) {
  const mail = transformWebToMail(section, context);
  const preheader = extractPreheader(mail);
  const sheets = {
    desktop: sheet(mail, preheader, DESKTOP_WIDTH, 120),
    mobile: sheet(mail, preheader, MOBILE_WIDTH, 75),
  };
  const hints = mail.ledger.entries.flatMap(({ id, intent: { emphasis, priority, role } }) =>
    emphasis === undefined && priority === undefined && role === undefined ? [] : [{
      id, ...(emphasis !== undefined && { emphasis }), ...(priority !== undefined && { priority }),
      ...(role !== undefined && { role }),
    }]);
  return {
    surface: 'mail',
    checkpoint: { stage: 1, mail, preheader, sheets },
    taste: { stage: 2, comparison: 'side-by-side', sectionId: mail.id,
      webFrames: { desktop: 'wide', mobile: 'compact' }, hints },
  };
}
