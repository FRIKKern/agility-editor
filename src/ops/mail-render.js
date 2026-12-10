import { fieldPath, isRecord } from '../model/binding.js';
import { attributionLine, blockWords, isMetric } from '../model/block-words.js';
import { boundField, noValueText } from '../model/bound-display.js';
import { safePageUrl } from '../model/page-url.js';
import { columnStacks, joinColumnRows } from './mail-columns.js';
import { mailForm } from './mail-form.js';
import { mailList } from './mail-list.js';
import { CALLOUT_GAP } from './mail-callout-gap.js';
import { BUTTON_CLOSE, BUTTON_LINK, BUTTON_OPEN, cellOf, RULED } from './mail-cells.js';
import { FIGURE } from './mail-metric.js';
import {
  ABSOLUTE, CLOSE, DESCRIPTION_STYLE, END_ROW, escape, IMAGE_STYLE, isAnchorSlug, MISSING_ALT, OPEN,
  validateMailHtml, visible,
} from './mail-markup.js';

export { validateMailHtml };
/** @typedef {import('../model/binding.js').DocValues} Data */
/** @typedef {{ field: { name: string, title?: string }, placeholder: boolean, value?: unknown }} BoundField */
/** @typedef {{
 *   id: string, type: string, sourceType?: string, content: Data, fallback?: Data,
 *   intent?: { boundFieldRefs?: string[] }, boundFields?: BoundField[]
 * }} MailNode */
/** @typedef {import('./mail-markup.js').MailSpec} MailSpec */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {'image-omitted' | 'image-description' | 'page-top-link'} FallbackKind */
/** @typedef {{ blockId: string, kind: FallbackKind }} MailFallback */
/** @typedef {{ sectionId?: string, note: (kind: FallbackKind) => void }} Row */

const record = (value) => isRecord(value) ? value : {};
const typeOf = (/** @type {MailNode} */ node) => node?.sourceType ?? node?.type;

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

const paragraph = (value, style = '') => `<p${style}>${escape(plain(value))}</p>`;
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
const embedded = (src) => /^data:/i.test(safePageUrl(src, true));

/** @param {Data} media @param {Row} row */
function image({ src, alt, caption }, row) {
  if (src == null || (typeof src === 'string' && !src.trim())) {
    row.note('image-omitted');
    const text = (visible(alt) ? paragraph(alt) : '') + optionalParagraph(caption);
    return text || '<p></p>'; // Keep the ledger row and any bound field markers with no visible image.
  }
  if (!visible(alt)) refuse('mail-alt', MISSING_ALT);
  const describe = embedded(src);
  if (describe) row.note('image-description');
  const media = describe
    ? paragraph(`Image: ${alt}`, DESCRIPTION_STYLE)
    : `<img src="${urlAttribute(src)}" alt="${escape(alt)}"${IMAGE_STYLE}>`;
  return media + optionalParagraph(caption);
}

/** @param {unknown} href @param {string} [sectionId] */
export const isPageTopLink = (href, sectionId) => href === '#' || (!!sectionId && href === `#${sectionId}`);

/** A block anchor can make the section fragment a real target in the message.
 * @param {MailNode[]} nodes @param {string} [sectionId] */
export function mailPageTopSectionId(nodes, sectionId) {
  const anchorOf = (node) => record(record(node?.content).anchor).slug ?? record(node?.content).anchor;
  return nodes.some((node) => anchorOf(node) === sectionId) ? undefined : sectionId;
}

// A link to the section root (or a bare '#') points at the page top. A message has none, and a client scrolls on its
// own, so the link is left out: its words alone would read as an instruction no reader can follow. Its row stays (the
// block's anchor and field markers) and the preview lists the difference. An absolute link with words is a button.
/** @param {Data} link @param {Row} row */
function action({ href, label }, row) {
  if (isPageTopLink(href, row.sectionId)) {
    row.note('page-top-link');
    return '';
  }
  const words = plain(label);
  if (typeof href === 'string' && ABSOLUTE.test(href) && visible(words))
    return `${BUTTON_OPEN}<a href="${escape(href)}"${BUTTON_LINK}>${escape(words)}${BUTTON_CLOSE}`;
  return `<a href="${urlAttribute(href)}">${escape(words)}</a>`;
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
  switch (typeOf(node)) {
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
    case 'button': {
      const field = boundField(content);
      const missing = field && value == null ? noValueText(field, node.boundFields?.map(({ field }) => field)) : '';
      if (field && record(content.binding).mode === 'text') {
        const label = missing || value;
        return content.href === undefined ? paragraph(label) : action({ href: content.href, label }, row);
      }
      if (missing) return paragraph(missing);
      return action({ href: value ?? content.href, label: content.label ?? content.text }, row);
    }
    case 'card':
    case 'hero': return card(content, row, value);
    case 'cards': return Array.isArray(content.items) ? content.items.map((item) => card(record(item), row)).join('')
      : card(content, row);
    case 'form': return mailForm(content);
    case 'field-bound':
      return paragraph(value ?? content.text ?? content.content);
    case 'list': return mailList(content) ?? paragraph(value ?? content.text ?? content.content);
    case 'quote': {
      const by = plain(content.attribution);
      return paragraph(value ?? content.text ?? content.content, DESCRIPTION_STYLE)
        + (visible(by) ? paragraph(attributionLine(by)) : '');
    }
    case 'callout': {
      const { title, text } = blockWords({ ...content, type: 'callout' });
      const figure = isMetric({ ...content, type: 'callout' }) ? FIGURE : '';
      return (title && `<p${figure}><strong>${escape(title)}</strong></p>`) + paragraph(value ?? text);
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

/** @param {MailNode} node @param {number} index @param {Finding[]} refusals @param {Row} row */
function renderRow(node, index, refusals, row) {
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
  const field = binding.field === undefined && typeOf(node) === 'field-bound'
    ? boundFields[0] : boundFields.find(({ field }) => field.name === binding.field);
  const value = (field?.placeholder ? undefined : field?.value) ?? binding.fallback;
  const slug = record(content.anchor).slug ?? content.anchor;
  const target = isAnchorSlug(slug) ? ` id="${escape(slug)}"` : '';
  const cell = cellOf(typeOf(node), isMetric({ ...content, type: 'callout' }));
  let body;
  try {
    body = renderContent(node, value, row);
  } catch (error) {
    if (!(error instanceof MailRenderRefusal)) throw error;
    refusals.push({ code: error.code, path: `rows[${index}]`, message: error.message });
    // Keep the row's anchor and field markers while validating the other rows. This table is never returned.
    body = '<p></p>';
  }
  return `<tr><td data-block-id="${escape(id)}"${target}${cell}>${markers}${body}${END_ROW}`;
}

/** Serialize flattened mail transform nodes in their supplied order. Invalid content throws before HTML is returned.
 * Stage 1 fallbacks are pushed to `fallbacks` so the preview can list them as differences from Web. The transform's
 * `bands` lay side-by-side blocks out as columns (mail-columns.js).
 * @param {MailNode[]} mailNodes @param {{ expectedSpec?: MailSpec, sectionId?: string, fallbacks?: MailFallback[],
 *   bands?: import('./mail-columns.js').MailBand[] }} [opts] @returns {string}
 */
export function renderMailHtml(mailNodes, opts = {}) {
  if (!Array.isArray(mailNodes) || !mailNodes.length) refuse('mail-empty', 'expected at least one mail node');
  const { fallbacks } = opts;
  /** @type {Finding[]} */ const refusals = [];
  const sectionId = mailPageTopSectionId(mailNodes, opts.sectionId);
  const ids = mailNodes.map((node) => node?.id), stacks = columnStacks(ids, opts.bands);
  const rows = Array.from(mailNodes, (node, index) => {
    const gap = RULED.has(typeOf(node)) && RULED.has(typeOf(mailNodes[index - 1]))
      && stacks[index] === stacks[index - 1];
    return (gap ? CALLOUT_GAP : '') + renderRow(node, index, refusals, {
      sectionId, note: (kind) => fallbacks?.push({ blockId: node?.id, kind }),
    });
  });
  const html = OPEN + joinColumnRows(ids, rows, opts.bands) + CLOSE;
  const { findings } = validateMailHtml(html, opts.expectedSpec);
  if (refusals.length) {
    const [finding] = refusals;
    throw Object.assign(new TypeError(finding.message),
      { code: finding.code, finding, findings: [...refusals, ...findings] });
  }
  if (findings.length) throw Object.assign(new TypeError(findings[0].message), { code: findings[0].code, findings });
  return html;
}
