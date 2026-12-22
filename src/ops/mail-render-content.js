// A block's words and pictures in a checked mail row. The article has a transport for inline attachments.
import { actionWords, attributionLine, blockWords, headingWords, isLead, isMetric } from '../model/block-words.js';
import { boundField, noValueText } from '../model/bound-display.js';
import { paragraphMarkup } from '../model/paragraph-runs.js';
import { isUnknown, readerBlock } from '../model/plain-block.js';
import { mailForm } from './mail-form.js';
import { mailImage } from './mail-image.js';
import { mailList } from './mail-list.js';
import { action } from './mail-action.js';
import { CREDIT, INTRO, TITLES } from './mail-article.js';
import { FIGURE } from './mail-metric.js';
import { DESCRIPTION_STYLE, escape, LEAD_INTRO, LEAD_TITLE, visible } from './mail-markup.js';
import { fieldsOf, isInteger, isList, isRecord, keyCount, optionalParagraph, paragraph, plain, refuse }
  from './mail-render-read.js';

/** @import { MailNode } from './mail-render.js' */
/** @import { Row } from './mail-links.js' */
/** @import { Attachment } from './mail-attachments.js' */
/** @typedef {import('../model/binding.js').DocValues} Data */

const record = (value) => isRecord(value) ? value : { __proto__: null };
export const typeOf = (/** @type {MailNode} */ node) => node?.sourceType ?? node?.type;
/** @param {unknown} value @param {unknown} [level] @param {string} [style] @param {Attachment[]} [pictures] */
function heading(value, level = 2, style = '', pictures = undefined) {
  if (typeof level !== 'number' || !isInteger(level) || level < 1 || level > 6)
    refuse('mail-heading', 'heading level must be from 1 to 6');
  if (pictures) style = TITLES[level - 1];
  return `<h${level}${style} dir="auto">${escape(plain(value))}</h${level}>`;
}

/** @param {Data} content @param {Row} row @param {unknown} [value] @param {boolean} [lead] */
function card(content, row, value, lead) {
  const { title, body, media, action: link } = record(content.slots);
  const name = value ?? content.heading ?? content.title ?? title;
  const [picture, call] = [content.media ?? media, content.action ?? link].map((part) =>
    record(isUnknown(part) ? undefined : part));
  // A card's title is a paragraph, as on /live; a Hero's is its heading.
  return (name == null ? '' : lead ? heading(name, content.level ?? 2, '', row.pictures) : paragraph(name))
    + optionalParagraph(content.text ?? content.body ?? content.content ?? body)
    + (keyCount(picture) ? mailImage(picture, row, row.pictures) : '')
    + (keyCount(call) ? action(call.href, call.label, row, lead) : '');
}

/** Escaped words with each line break kept. @param {string} text */
function broken(text) {
  const words = escape(text);
  let out = '';
  for (let i = 0; i < words.length; i++) out += words[i] === '\n' ? '<br>' : words[i];
  return out;
}

/** @param {MailNode} node @param {unknown} value @param {Row} row @param {unknown} pageUrl @returns {string} */
export function renderContent(node, value, row, pageUrl) {
  const { content } = node, lead = isLead({ ...content, type: typeOf(node) });
  switch (typeOf(node)) {
    case 'heading':
      return heading(value ?? headingWords(content) ?? content.label, content.level ?? 2,
        lead && content.level === 1 ? LEAD_TITLE : '', row.pictures);
    case 'figure':
    case 'image': {
      const child = record(content.child);
      const media = record(value);
      return mailImage({
        src: (typeof value === 'string' ? value : media.src) ?? content.src ?? child.src ?? node.fallback?.src,
        alt: media.alt ?? content.alt ?? child.alt ?? node.fallback?.alt,
        caption: content.caption ?? child.caption ?? node.fallback?.caption,
        decorative: content.decorative ?? child.decorative,
      }, row, row.pictures);
    }
    case 'action':
    case 'link':
    case 'button': {
      const field = boundField(content);
      const missing = field && value == null ? noValueText(field, fieldsOf(node.boundFields)) : '';
      if (field && record(content.binding).mode === 'text') {
        const label = missing || value;
        return content.href === undefined ? paragraph(label) : action(content.href, label, row, lead);
      }
      if (missing) return paragraph(missing);
      const label = typeOf(node) === 'action' ? actionWords(content) : content.label ?? content.text;
      return action(value ?? content.href, label, row, lead);
    }
    case 'hero': return card(content, row, value, true);
    case 'card': return card(content, row, value);
    case 'cards': {
      if (!isList(content.items)) return card(content, row);
      let out = '';
      for (let i = 0; i < content.items.length; i++) out += card(record(content.items[i]), row);
      return out;
    }
    case 'form': return mailForm(content, pageUrl);
    case 'field-bound':
      return paragraph(value ?? content.text ?? content.content);
    case 'list': return mailList(content) ?? paragraph(value ?? content.text ?? content.content);
    case 'quote': {
      const by = plain(content.attribution);
      return paragraph(value ?? content.text ?? content.content, DESCRIPTION_STYLE, true)
        + (visible(by) ? paragraph(attributionLine(by), row.pictures ? CREDIT : '') : '');
    }
    case 'callout': {
      const { title, text } = blockWords({ ...content, type: 'callout' });
      const figure = isMetric({ ...content, type: 'callout' }) ? FIGURE : '';
      return (title && `<p${figure} dir="auto"><strong>${escape(title)}</strong></p>`) + paragraph(value ?? text);
    }
    case 'body':
    case 'paragraph':
    case 'text':
    case 'rich-text': {
      const body = value ?? content.text ?? content.content ?? record(content.slots).body;
      const style = lead ? (row.pictures ? INTRO : LEAD_INTRO) : '';
      const rich = paragraphMarkup(body, broken);
      return optionalParagraph(content.title) + (rich === undefined
        ? paragraph(body, style, typeOf(node) === 'paragraph') : `<p${style} data-rich="true" dir="auto">${rich}</p>`);
    }
    default: {
      // A type with no row of its own is sent as its words (model/plain-block.js), never dropped or refused.
      const field = boundField(content), words = value ?? (field && noValueText(field, fieldsOf(node.boundFields)));
      const live = words != null && words !== '' && { content: words, text: undefined };
      const shown = readerBlock({ ...content, ...live, id: node.id, type: typeOf(node) });
      if (shown.type !== 'paragraph' || typeOf(node) === 'video')
        return refuse('mail-node', 'unsupported mail node type');
      return renderContent({ id: node.id, type: 'paragraph', content: shown }, undefined, row, pageUrl);
    }
  }
}
