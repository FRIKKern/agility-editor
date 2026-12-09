import { fieldPath, isRecord } from '../model/binding.js';
import { safePageUrl } from '../model/page-url.js';
import {
  CLOSE, DESCRIPTION_STYLE, END_ROW, escape, IMAGE_STYLE, isAnchorSlug, OPEN, validateMailHtml, visible,
} from './mail-markup.js';

export { validateMailHtml };
/** @typedef {import('../model/binding.js').DocValues} Data */
/** @typedef {{ field: { name: string }, placeholder: boolean, value?: unknown }} BoundField */
/** @typedef {{
 *   id: string, type: string, sourceType?: string, content: Data, fallback?: Data,
 *   intent?: { boundFieldRefs?: string[] }, boundFields?: BoundField[]
 * }} MailNode */
/** @typedef {import('./mail-markup.js').MailSpec} MailSpec */
/** @typedef {'image-description' | 'page-top-link'} FallbackKind */
/** @typedef {{ blockId: string, kind: FallbackKind }} MailFallback */
/** @typedef {{ sectionId?: string, note: (kind: FallbackKind) => void }} Row */

const record = (value) => isRecord(value) ? value : {};

/** @param {string} code @param {string} message @returns {never} */
function refuse(code, message) {
  throw Object.assign(new TypeError(message), { code });
}

function plain(value) {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return String(value);
  if (Array.isArray(value)) return value.map(plain).join('');
  if (isRecord(value)) {
    if (Array.isArray(value.blocks)) return value.blocks.map(plain).join('\n');
    if (value.text !== undefined || value.content !== undefined) return plain(value.text ?? value.content);
  }
  return refuse('mail-text', 'expected plain text or text-bearing content');
}

const paragraph = (value) => `<p>${escape(plain(value))}</p>`;
const optionalParagraph = (value) => value == null ? '' : paragraph(value);

/** @param {unknown} value @param {unknown} [level] */
function heading(value, level = 2) {
  if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 6)
    refuse('mail-heading', 'heading level must be from 1 to 6');
  return `<h${level}>${escape(plain(value))}</h${level}>`;
}

function urlAttribute(value) {
  // An empty attribute lets validation report a missing URL alongside anchor findings.
  return typeof value === 'string' ? escape(value) : '';
}

// Mail never carries a data: URL. An image Web can show inline reads as its description (Stage 1, ADR 0008).
const embedded = (src) => typeof src === 'string' && safePageUrl(src, true).startsWith('data:');

/** @param {Data} media @param {Row} row */
function image({ src, alt, caption }, row) {
  if (!visible(alt)) refuse('mail-alt', 'a figure needs nonempty alt text');
  if (embedded(src)) row.note('image-description');
  const media = src == null ? paragraph(alt) : embedded(src)
    ? `<p${DESCRIPTION_STYLE}>${escape(`Image: ${alt}`)}</p>`
    : `<img src="${urlAttribute(src)}" alt="${escape(alt)}"${IMAGE_STYLE}>`;
  return media + optionalParagraph(caption);
}

// A link to the section root (or a bare '#') points at the page top, which a message does not have: keep its words.
/** @param {Data} link @param {Row} row */
function action({ href, label }, row) {
  if (href === '#' || (row.sectionId && href === `#${row.sectionId}`)) {
    row.note('page-top-link');
    return paragraph(label);
  }
  return `<a href="${urlAttribute(href)}">${escape(plain(label))}</a>`;
}

/** @param {Data} content @param {Row} row @param {unknown} [value] */
function card(content, row, value) {
  const { title, body, media, action: link } = record(content.slots);
  const name = value ?? content.heading ?? content.title ?? title;
  const picture = record(content.media ?? media);
  const call = record(content.action ?? link);
  return (name == null ? '' : heading(name, content.level ?? 2))
    + optionalParagraph(content.text ?? content.body ?? content.content ?? body)
    + (Object.keys(picture).length ? image(picture, row) : '')
    + (Object.keys(call).length ? action(call, row) : '');
}

/** @param {MailNode} node @param {unknown} value @param {Row} row */
function renderContent(node, value, row) {
  const { content } = node;
  switch (node.sourceType ?? node.type) {
    case 'heading':
      return heading(value ?? content.heading ?? content.text ?? content.content ?? content.label, content.level ?? 2);
    case 'figure':
    case 'image': {
      const child = record(content.child);
      const media = record(value);
      return image({
        src: (typeof value === 'string' ? value : media.src) ?? content.src ?? child.src ?? node.fallback?.src,
        alt: media.alt ?? content.alt ?? child.alt ?? node.fallback?.alt,
        caption: content.caption ?? child.caption ?? node.fallback?.caption,
      }, row);
    }
    case 'action':
    case 'link':
    case 'button': return action({ href: value ?? content.href, label: content.label ?? content.text }, row);
    case 'card':
    case 'hero': return card(content, row, value);
    case 'cards': return Array.isArray(content.items) ? content.items.map((item) => card(record(item), row)).join('')
      : card(content, row);
    case 'field-bound':
      return paragraph(value ?? content.text ?? content.content);
    case 'quote':
      return paragraph(value ?? content.text ?? content.content) + optionalParagraph(content.attribution);
    case 'body':
    case 'paragraph':
    case 'text':
    case 'rich-text':
    case 'callout':
      return optionalParagraph(content.title) +
        paragraph(value ?? content.text ?? content.content ?? record(content.slots).body);
    default: return refuse('mail-node', 'unsupported mail node type');
  }
}

/** @param {MailNode} node @param {Row} row */
function renderRow(node, row) {
  if (!visible(node?.id) || !isRecord(node.content)) refuse('mail-node', 'a mail node needs an id and content data');
  const { id, content, intent, boundFields = [] } = node;
  const child = record(content.child);
  const binding = record(content.binding ?? child.binding);
  const fields = boundFields.map(({ field }) => field.name);
  const refs = new Set([...fields, ...(intent?.boundFieldRefs ?? [])]);
  if (content.binding !== undefined || child.binding !== undefined) {
    if (!fieldPath(binding.field)) refuse('mail-field-ref', 'expected a valid Document Field path');
    refs.add(/** @type {string} */ (binding.field));
  }
  const markers = [...refs].map((ref) => {
    if (!fieldPath(ref)) refuse('mail-field-ref', 'expected a valid Document Field path');
    return `<span data-field-ref="${escape(ref)}"></span>`;
  }).join('');
  const field = binding.field === undefined && (node.sourceType ?? node.type) === 'field-bound'
    ? boundFields[0] : boundFields.find(({ field }) => field.name === binding.field);
  const value = (field?.placeholder ? undefined : field?.value) ?? binding.fallback;
  const slug = record(content.anchor).slug ?? content.anchor;
  const target = isAnchorSlug(slug) ? ` id="${escape(slug)}"` : '';
  return `<tr><td data-block-id="${escape(id)}"${target}>${markers}${renderContent(node, value, row)}${END_ROW}`;
}

/** Serialize flattened mail transform nodes in their supplied order. Invalid content throws before HTML is returned.
 * Each Stage 1 fallback the stack takes (an inline image as its description, a page-top link as its words) is
 * pushed to `fallbacks` so the preview can list it as a difference from Web.
 * @param {MailNode[]} mailNodes
 * @param {{ expectedSpec?: MailSpec, sectionId?: string, fallbacks?: MailFallback[] }} [opts] @returns {string}
 */
export function renderMailHtml(mailNodes, opts = {}) {
  if (!Array.isArray(mailNodes) || !mailNodes.length) refuse('mail-empty', 'expected at least one mail node');
  const { fallbacks } = opts;
  // A block anchor that reuses the section id is a real target in the message, so that link stays a link.
  const anchorOf = (node) => record(record(node?.content).anchor).slug ?? record(node?.content).anchor;
  const sectionId = mailNodes.some((node) => anchorOf(node) === opts.sectionId) ? undefined : opts.sectionId;
  const rows = Array.from(mailNodes, (node) => renderRow(node, {
    sectionId, note: (kind) => fallbacks?.push({ blockId: node?.id, kind }),
  }));
  const html = OPEN + rows.join('') + CLOSE;
  const { findings } = validateMailHtml(html, opts.expectedSpec);
  if (findings.length) throw Object.assign(new TypeError(findings[0].message), { code: findings[0].code, findings });
  return html;
}
