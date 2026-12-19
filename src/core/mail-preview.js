import { blockWords, headingWords, isMetric } from '../model/block-words.js';
import { isDataRecord } from '../model/intent.js';
import { listLines, listOf } from '../model/list-items.js';
import { field } from '../ops/mail-context.js';
import { transformWebToMail } from '../ops/mail-transform.js';
import { cutPreview, planInbox, startsAsTemplate } from './mail-inbox.js';
import { readPreview } from './mail-preview-read.js';

/** @typedef {ReturnType<typeof transformWebToMail>} Mail */
/** @typedef {import('../ops/mail-transform.js').BindingContext} BindingContext */
/** @typedef {import('../ops/mail-transform.js').MailNode} MailNode */
/** @typedef {{ text: string, source: 'explicit' | 'body' | 'none', hiddenPadding: boolean, blockId?: string }} Lead */
/** @typedef {{ text: string, source: 'explicit' | 'heading' | 'none', blockId?: string }} Subject */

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

/** A hero's or card's body words, never its title, caption or action. @param {Record<string, unknown>} content */
function cardBody(content) {
  return readableText(content.text ?? content.body ?? content.content ?? record(content.slots).body);
}

/** A block's prose as a reader sees it, or '' for a heading, a link, an image, a metric or no words.
 * @param {MailNode} node */
function proseText(node) {
  const { content, sourceType } = node;
  const value = boundTextValue(node);
  switch (sourceType) {
    case 'heading': case 'figure': case 'image': case 'action': case 'link': case 'button': return '';
    case 'hero': return cardBody(content);
    case 'cards':
      return Array.isArray(content.items) ? content.items.map((item) => cardBody(record(item))).find(Boolean) ?? ''
        : cardBody(content);
    case 'list': {
      const list = listOf({ ...content, type: 'list' });
      return list ? firstText(...listLines(list).map(({ text }) => text)) : readableText(value ?? content.text);
    }
    case 'callout':
      return isMetric({ ...content, type: sourceType }) ? ''
        : readableText(value ?? blockWords({ ...content, type: sourceType })?.text);
    case 'quote': return readableText(value ?? content.text ?? content.content);
    case 'field-bound': return readableText(value ?? content.text ?? content.content);
    default: return readableText(value ?? content.text ?? content.content ?? record(content.slots).body);
  }
}

/** @param {unknown} value @param {string} name */
function authored(value, name) {
  const text = value ?? '';
  if (typeof text !== 'string') throw new TypeError(`mail ${name} must be a string`);
  return text;
}

/** The author's subject, else the page's main heading: its first level-1 heading, else its first heading.
 * @param {Mail} mail @param {MailNode[]} nodes @returns {Subject} */
function pickSubject({ sectionData }, nodes) {
  const explicit = readableText(authored(field(sectionData, 'subject'), 'subject'));
  if (explicit) return { text: explicit, source: 'explicit' };
  const headings = nodes.flatMap((node) => {
    const text = node.sourceType === 'heading' ? readableText(boundTextValue(node) ?? headingWords(node.content)) : '';
    return text ? [{ text, source: /** @type {const} */ ('heading'), blockId: node.id, level: node.content.level }]
      : [];
  });
  const main = headings.find(({ level }) => level === 1) ?? headings[0];
  return main ? { text: main.text, source: main.source, blockId: main.blockId } : { text: '', source: 'none' };
}

/** The author's preheader, else the first prose a reader gets that is not a template's starter words, cut short.
 * @param {Mail} mail @param {MailNode[]} nodes @param {BindingContext} [context] @returns {Lead} */
function extractPreheader({ sectionData }, nodes, context) {
  const raw = authored(field(sectionData, 'preheader'), 'preheader');
  const hiddenPadding = PAD_MARK.test(raw.slice(paddingStart(raw)));
  const explicit = readableText(raw);
  if (explicit) return { text: explicit, source: 'explicit', hiddenPadding };
  for (const node of nodes) {
    const text = proseText(node);
    if (text && !startsAsTemplate(node, context)) return { text: cutPreview(text), source: 'body', blockId: node.id,
      hiddenPadding };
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
 * Plan both Tier-1 mail sheets from a Web section, with the inbox copy (mail-inbox.js). The subject is the section's
 * authored `subject`, else its main heading; the preheader its authored `preheader`, else the first prose in the mail,
 * cut short. `envelope` is the message as sent, its HTML opening with `envelope.preheader.html`. The per-sheet inbox
 * limits are estimates in graphemes.
 * `hiddenPadding` records a padding suffix on the authored value, including when the snippet falls back to body copy.
 * Stage 2 references the matching Web frames and carries visual intent for a side-by-side comparison.
 * The section and the context are read once, as own data (mail-preview-read.js); every step after reads the copy.
 * @param {unknown} section @param {BindingContext} [given]
 */
export function planMailPreview(section, given) {
  const read = readPreview(section, given);
  const context = /** @type {BindingContext | undefined} */ (read.context);
  return plan(read.section, context);
}

/** @param {unknown} section @param {BindingContext} [context] */
function plan(section, context) {
  const mail = transformWebToMail(section, context);
  const nodes = mail.chunks.flatMap((chunk) => chunk.nodes);
  const subject = pickSubject(mail, nodes);
  const preheader = extractPreheader(mail, nodes, context);
  const envelope = planInbox({ mail, subject, preheader }, context);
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
    checkpoint: { stage: 1, mail, subject, preheader, envelope, sheets },
    taste: { stage: 2, comparison: 'side-by-side', sectionId: mail.id,
      webFrames: { desktop: 'wide', mobile: 'compact' }, hints },
  };
}
