import { fieldPath, isRecord } from '../model/binding.js';
import { actionWords, attributionLine, blockWords, headingWords, isLead, isMetric } from '../model/block-words.js';
import { boundField, noValueText } from '../model/bound-display.js';
import { safePageUrl } from '../model/page-url.js';
import { columnStacks, joinColumnRows } from './mail-columns.js';
import { mailForm } from './mail-form.js';
import { mailList } from './mail-list.js';
import { anchorFallback, anchorTargets, isPageTopLink, mailPageTopSectionId, pageAddress, rowAnchor, urlAttribute }
  from './mail-links.js';
import { BUTTON_CLOSE, BUTTON_LINK, BUTTON_OPEN, cellOf, chip, RULED } from './mail-cells.js';
import { FIGURE } from './mail-metric.js';
import { MailRenderRefusal, optionalParagraph, paragraph, plain, refuse } from './mail-text.js';
import {
  ABSOLUTE, CALLOUT_GAP, CLOSE, DESCRIPTION_STYLE, END_ROW, escape, IMAGE_STYLE, LEAD_ACTION, LEAD_INTRO, LEAD_TITLE,
  OPEN, relativeMailUrl, safeUrl, validateMailHtml, visible,
} from './mail-markup.js';

export { validateMailHtml };
export { isPageTopLink, mailPageTopSectionId };
/** @typedef {import('../model/binding.js').DocValues} Data */
/** @typedef {{ field: { name: string, title?: string }, placeholder: boolean, value?: unknown }} BoundField */
/** @typedef {{
 *   id: string, type: string, sourceType?: string, content: Data, fallback?: Data,
 *   intent?: { boundFieldRefs?: string[] }, boundFields?: BoundField[]
 * }} MailNode */
/** @typedef {import('./mail-markup.js').MailSpec} MailSpec */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @import {Row} from './mail-links.js' */
/** @typedef {import('./mail-links.js').MailFallback} MailFallback */

const record = (value) => isRecord(value) ? value : {};
const typeOf = (/** @type {MailNode} */ node) => node?.sourceType ?? node?.type;

/** @param {unknown} value @param {unknown} [level] @param {string} [style] */
function heading(value, level = 2, style = '') {
  if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 6)
    refuse('mail-heading', 'heading level must be from 1 to 6');
  return `<h${level}${style}>${escape(plain(value))}</h${level}>`;
}

// Mail never carries a data: URL. An image Web can show inline reads as its description (Stage 1, ADR 0008).
const embedded = (src) => /^data:/i.test(safePageUrl(src, true));

/** @param {Data} media @param {Row} row */
function image({ src, alt, caption, decorative }, row) {
  // Keep the ledger row and any bound field markers with no visible image.
  if (src == null || (typeof src === 'string' && !src.trim())) {
    row.note('image-omitted');
    return (visible(alt) ? paragraph(alt) : '') + optionalParagraph(caption) || '<p></p>';
  }
  const bare = decorative === true || decorative === 'yes';
  // Where mail apps block images, one without alt shows as its file name or nothing at all, and a caption is not
  // a description: leave it out and say so (Stage 1, ADR 0008). A decorative image has empty alt by design.
  if (!bare && !visible(alt)) {
    row.note({ kind: 'image-no-alt', label: plain(caption) });
    return optionalParagraph(caption) || '<p></p>';
  }
  const words = bare || !visible(alt) ? '' : alt, describe = embedded(src);
  if (describe && words) row.note('image-description');
  // A site path goes out at an https page address; another address lists it.
  const local = !describe && relativeMailUrl(src), full = local && pageAddress(local, row.pageUrl);
  if (local && !full && row.pageUrl) row.note({ kind: 'relative-image', href: local.toWellFormed(), label: words });
  const media = describe ? words && paragraph(`Image: ${words}`, DESCRIPTION_STYLE)
    : `<img src="${urlAttribute(full || src)}" alt="${escape(words)}"${IMAGE_STYLE}>`;
  return media + optionalParagraph(caption) || '<p></p>';
}

/** @param {unknown} href @param {unknown} label @param {Row} row @param {boolean} [lead] */
function action(href, label, row, lead) {
  if (isPageTopLink(href, row.sectionId)) {
    row.note('page-top-link');
    return '';
  }
  const words = plain(label);
  if (anchorFallback(href, words, row)) return paragraph(words);
  const relative = relativeMailUrl(href);
  if (relative) {
    row.note({ kind: 'relative-action', href: relative.toWellFormed(), label: words });
    return paragraph(words, lead ? LEAD_ACTION : '');
  }
  const outside = typeof href === 'string' && ABSOLUTE.test(href);
  // A Hero's action is the filled button; any other is Web's smaller chip, also for a fragment inside the message.
  if (lead && outside && visible(words))
    return `${BUTTON_OPEN}<a href="${escape(href)}"${BUTTON_LINK}>${escape(words)}${BUTTON_CLOSE}`;
  if ((outside || (typeof href === 'string' && href.startsWith('#') && safeUrl(href, true))) && visible(words))
    return chip(escape(href), escape(words));
  return `<a href="${urlAttribute(href)}">${escape(words)}</a>`;
}

/** @param {Data} content @param {Row} row @param {unknown} [value] @param {boolean} [lead] */
function card(content, row, value, lead) {
  const { title, body, media, action: link } = record(content.slots);
  const name = value ?? content.heading ?? content.title ?? title;
  const picture = record(content.media ?? media);
  const call = record(content.action ?? link);
  return (name == null ? '' : heading(name, content.level ?? 2))
    + optionalParagraph(content.text ?? content.body ?? content.content ?? body)
    + (Object.keys(picture).length ? image(picture, row) : '')
    + (Object.keys(call).length ? action(call.href, call.label, row, lead) : '');
}

/** @param {MailNode} node @param {unknown} value @param {Row} row @param {unknown} pageUrl */
function renderContent(node, value, row, pageUrl) {
  const { content } = node, lead = isLead({ ...content, type: typeOf(node) });
  switch (typeOf(node)) {
    case 'heading':
      return heading(value ?? headingWords(content) ?? content.label, content.level ?? 2,
        lead && content.level === 1 ? LEAD_TITLE : '');
    case 'figure':
    case 'image': {
      const child = record(content.child);
      const media = record(value);
      return image({
        src: (typeof value === 'string' ? value : media.src) ?? content.src ?? child.src ?? node.fallback?.src,
        alt: media.alt ?? content.alt ?? child.alt ?? node.fallback?.alt,
        caption: content.caption ?? child.caption ?? node.fallback?.caption,
        decorative: content.decorative ?? child.decorative,
      }, row);
    }
    case 'action':
    case 'link':
    case 'button': {
      const field = boundField(content);
      const missing = field && value == null ? noValueText(field, node.boundFields?.map(({ field }) => field)) : '';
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
    case 'cards': return Array.isArray(content.items) ? content.items.map((item) => card(record(item), row)).join('')
      : card(content, row);
    case 'form': return mailForm(content, pageUrl);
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
        paragraph(value ?? content.text ?? content.content ?? record(content.slots).body, lead ? LEAD_INTRO : '');
    default: return refuse('mail-node', 'unsupported mail node type');
  }
}

/** @param {MailNode} node @param {number} index @param {Finding[]} refusals @param {Row} row
 * @param {unknown} pageUrl */
function renderRow(node, index, refusals, row, pageUrl) {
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
  const target = rowAnchor(content, row);
  const cell = cellOf(typeOf(node), isMetric({ ...content, type: 'callout' }));
  let body;
  try {
    body = renderContent(node, value, row, pageUrl);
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
 *   degradeAnchors?: boolean, pageUrl?: unknown, bands?: import('./mail-columns.js').MailBand[] }} [opts]
 * @returns {string}
 */
export function renderMailHtml(mailNodes, opts = {}) {
  if (!Array.isArray(mailNodes) || !mailNodes.length) refuse('mail-empty', 'expected at least one mail node');
  const { fallbacks } = opts;
  /** @type {Finding[]} */ const refusals = [];
  const sectionId = mailPageTopSectionId(mailNodes, opts.sectionId);
  const targets = opts.degradeAnchors ? anchorTargets(mailNodes) : undefined;
  const ids = mailNodes.map((node) => node?.id), stacks = columnStacks(ids, opts.bands);
  const rows = Array.from(mailNodes, (node, index) => {
    const gap = RULED.has(typeOf(node)) && RULED.has(typeOf(mailNodes[index - 1]))
      && stacks[index] === stacks[index - 1];
    return (gap ? CALLOUT_GAP : '') + renderRow(node, index, refusals, {
      sectionId, targets, pageUrl: opts.pageUrl, note: (reason) =>
        fallbacks?.push({ blockId: node?.id, ...(typeof reason === 'string' ? { kind: reason } : reason) }),
    }, opts.pageUrl);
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
