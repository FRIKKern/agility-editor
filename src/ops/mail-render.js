import { fieldPath, isRecord } from '../model/binding.js';
import { mailForm } from './mail-form.js';
import { mailList } from './mail-list.js';
import {
  CALLOUT_CELL, CLOSE, END_ROW, escape, IMAGE_STYLE, isAnchorSlug, MISSING_ALT, OPEN, validateMailHtml, visible,
} from './mail-markup.js';

export { validateMailHtml };
/** @typedef {import('../model/binding.js').DocValues} Data */
/** @typedef {{ field: { name: string }, placeholder: boolean, value?: unknown }} BoundField */
/** @typedef {{
 *   id: string, type: string, sourceType?: string, content: Data, fallback?: Data,
 *   intent?: { boundFieldRefs?: string[] }, boundFields?: BoundField[]
 * }} MailNode */
/** @typedef {import('./mail-markup.js').MailSpec} MailSpec */
/** @typedef {import('../model/types.js').Finding} Finding */

const record = (value) => isRecord(value) ? value : {};

class MailRenderRefusal extends TypeError {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** @param {string} code @param {string} message @returns {never} */
function refuse(code, message) {
  throw new MailRenderRefusal(code, message);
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

/** @param {Data} media */
function image({ src, alt, caption }) {
  if (!visible(alt)) refuse('mail-alt', MISSING_ALT);
  const media = src == null ? paragraph(alt) : `<img src="${urlAttribute(src)}" alt="${escape(alt)}"${IMAGE_STYLE}>`;
  return media + optionalParagraph(caption);
}

/** @param {Data} link */
function action({ href, label }) {
  return `<a href="${urlAttribute(href)}">${escape(plain(label))}</a>`;
}

/** @param {Data} content @param {unknown} [value] */
function card(content, value) {
  const { title, body, media, action: link } = record(content.slots);
  const name = value ?? content.heading ?? content.title ?? title;
  const picture = record(content.media ?? media);
  const call = record(content.action ?? link);
  return (name == null ? '' : heading(name, content.level ?? 2))
    + optionalParagraph(content.text ?? content.body ?? content.content ?? body)
    + (Object.keys(picture).length ? image(picture) : '')
    + (Object.keys(call).length ? action(call) : '');
}

/** @param {MailNode} node @param {unknown} value */
function renderContent(node, value) {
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
      });
    }
    case 'action':
    case 'link':
    case 'button': return action({ href: value ?? content.href, label: content.label ?? content.text });
    case 'card':
    case 'hero': return card(content, value);
    case 'cards': return Array.isArray(content.items) ? content.items.map((item) => card(record(item))).join('')
      : card(content);
    case 'form': return mailForm(content);
    case 'field-bound':
      return paragraph(value ?? content.text ?? content.content);
    case 'list': return mailList(content) ?? paragraph(value ?? content.text ?? content.content);
    case 'quote':
      return paragraph(value ?? content.text ?? content.content) + optionalParagraph(content.attribution);
    case 'callout': {
      const title = plain(content.title);
      return (title.trim() ? `<p><strong>${escape(title)}</strong></p>` : '') +
        paragraph(value ?? content.text ?? content.content ?? record(content.slots).body);
    }
    case 'body':
    case 'paragraph':
    case 'text':
    case 'rich-text':
      return optionalParagraph(content.title) +
        paragraph(value ?? content.text ?? content.content ?? record(content.slots).body);
    default: return refuse('mail-node', 'unsupported mail node type');
  }
}

/** @param {MailNode} node @param {number} index @param {Finding[]} refusals */
function renderRow(node, index, refusals) {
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
  const cell = (node.sourceType ?? node.type) === 'callout' ? CALLOUT_CELL : '';
  let body;
  try {
    body = renderContent(node, value);
  } catch (error) {
    if (!(error instanceof MailRenderRefusal)) throw error;
    refusals.push({ code: error.code, path: `rows[${index}]`, message: error.message });
    // Keep the row's anchor and field markers while validating the other rows. This table is never returned.
    body = '<p></p>';
  }
  return `<tr><td data-block-id="${escape(id)}"${target}${cell}>${markers}${body}${END_ROW}`;
}

/** Serialize flattened mail transform nodes in their supplied order. Invalid content throws before HTML is returned.
 * @param {MailNode[]} mailNodes @param {{ expectedSpec?: MailSpec }} [opts] @returns {string}
 */
export function renderMailHtml(mailNodes, opts = {}) {
  if (!Array.isArray(mailNodes) || !mailNodes.length) refuse('mail-empty', 'expected at least one mail node');
  /** @type {Finding[]} */ const refusals = [];
  const html = OPEN + Array.from(mailNodes, (node, index) => renderRow(node, index, refusals)).join('') + CLOSE;
  const { findings } = validateMailHtml(html, opts.expectedSpec);
  if (refusals.length) {
    const [finding] = refusals;
    throw Object.assign(new TypeError(finding.message),
      { code: finding.code, finding, findings: [...refusals, ...findings] });
  }
  if (findings.length) throw Object.assign(new TypeError(findings[0].message), { code: findings[0].code, findings });
  return html;
}
