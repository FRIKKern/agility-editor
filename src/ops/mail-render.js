// Mail rows from flattened mail transform nodes. The nodes and options are read once per call as own data
// (mail-render-read.js) and rendered from those copies on built-ins taken at load.
import { fieldPath } from '../model/binding.js';
import { actionWords, attributionLine, blockWords, headingWords, isLead, isMetric } from '../model/block-words.js';
import { boundField, noValueText } from '../model/bound-display.js';
import { columnStacks, joinColumnRows } from './mail-columns.js';
import { mailForm } from './mail-form.js';
import { mailImage } from './mail-image.js';
import { mailList } from './mail-list.js';
import { anchorFallback, anchorTargets, isPageTopLink, mailPageTopSectionId, rowAnchor, urlAttribute }
  from './mail-links.js';
import { BUTTON_CLOSE, BUTTON_LINK, BUTTON_OPEN, cellOf, chip, RULED } from './mail-cells.js';
import { FIGURE } from './mail-metric.js';
import {
  ABSOLUTE, CALLOUT_GAP, CLOSE, DESCRIPTION_STYLE, END_ROW, escape, LEAD_ACTION, LEAD_INTRO, LEAD_TITLE,
  OPEN, relativeMailUrl, safeUrl, validateMailHtml, visible,
} from './mail-markup.js';
import { append, fieldsOf, isA, isInteger, isList, isRecord, keyCount, MailRenderRefusal, matches, once, opens,
  optionalParagraph, paragraph, plain, readCall, refusal, refuse, report, spreadOf, wellFormed }
  from './mail-render-read.js';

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

const record = (value) => isRecord(value) ? value : { __proto__: null };
const typeOf = (/** @type {MailNode} */ node) => node?.sourceType ?? node?.type;
/** @param {unknown} value @param {unknown} [level] @param {string} [style] */
function heading(value, level = 2, style = '') {
  if (typeof level !== 'number' || !isInteger(level) || level < 1 || level > 6)
    refuse('mail-heading', 'heading level must be from 1 to 6');
  return `<h${level}${style} dir="auto">${escape(plain(value))}</h${level}>`;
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
    row.note({ kind: 'relative-action', href: wellFormed(relative), label: words });
    return paragraph(words, lead ? LEAD_ACTION : '');
  }
  const outside = typeof href === 'string' && matches(ABSOLUTE, href);
  // A Hero's action is the filled button; any other is Web's smaller chip, also for a fragment inside the message.
  if (lead && outside && visible(words))
    return `${BUTTON_OPEN}<a href="${escape(href)}"${BUTTON_LINK} dir="auto">${escape(words)}${BUTTON_CLOSE}`;
  if ((outside || (typeof href === 'string' && opens(href, '#') && safeUrl(href, true))) && visible(words))
    return chip(escape(href), escape(words));
  return `<a href="${urlAttribute(href)}" dir="auto">${escape(words)}</a>`;
}

/** @param {Data} content @param {Row} row @param {unknown} [value] @param {boolean} [lead] */
function card(content, row, value, lead) {
  const { title, body, media, action: link } = record(content.slots);
  const name = value ?? content.heading ?? content.title ?? title;
  const picture = record(content.media ?? media);
  const call = record(content.action ?? link);
  // A card's title is a paragraph, as on /live; a Hero's is its heading.
  return (name == null ? '' : lead ? heading(name, content.level ?? 2) : paragraph(name))
    + optionalParagraph(content.text ?? content.body ?? content.content ?? body)
    + (keyCount(picture) ? mailImage(picture, row) : '')
    + (keyCount(call) ? action(call.href, call.label, row, lead) : '');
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
      return mailImage({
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
      return paragraph(value ?? content.text ?? content.content, DESCRIPTION_STYLE)
        + (visible(by) ? paragraph(attributionLine(by)) : '');
    }
    case 'callout': {
      const { title, text } = blockWords({ ...content, type: 'callout' });
      const figure = isMetric({ ...content, type: 'callout' }) ? FIGURE : '';
      return (title && `<p${figure} dir="auto"><strong>${escape(title)}</strong></p>`) + paragraph(value ?? text);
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
  const fields = fieldsOf(boundFields), refs = /** @type {unknown[]} */ ([]);
  for (let i = 0; i < fields.length; i++) once(refs, fields[i].name);
  const extra = spreadOf(intent?.boundFieldRefs ?? []);
  for (let i = 0; i < extra.length; i++) once(refs, extra[i]);
  if (content.binding !== undefined || child.binding !== undefined) {
    if (!fieldPath(binding.field)) refuse('mail-field-ref', 'expected a valid Document Field path');
    once(refs, binding.field);
  }
  let markers = '';
  for (let i = 0; i < refs.length; i++) {
    if (!fieldPath(refs[i])) refuse('mail-field-ref', 'expected a valid Document Field path');
    markers += `<span data-field-ref="${escape(/** @type {string} */ (refs[i]))}"></span>`;
  }
  let field = binding.field === undefined && typeOf(node) === 'field-bound' && boundFields.length
    ? boundFields[0] : undefined;
  for (let i = 0; !field && binding.field !== undefined && i < fields.length; i++)
    if (fields[i].name === binding.field) field = boundFields[i];
  if (!field && binding.field === undefined && typeOf(node) !== 'field-bound')
    for (let i = 0; !field && i < fields.length; i++) if (fields[i].name === undefined) field = boundFields[i];
  const value = (field?.placeholder ? undefined : field?.value) ?? binding.fallback;
  const target = rowAnchor(content, row);
  const cell = cellOf(typeOf(node), isMetric({ ...content, type: 'callout' }));
  let body;
  try {
    body = renderContent(node, value, row, pageUrl);
  } catch (error) {
    if (!isA(MailRenderRefusal, error)) throw error;
    append(refusals, { code: error.code, path: `rows[${index}]`, message: error.message });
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
  const { nodes, fallbacks, sectionIdOption, degrade, pageUrl, expectedSpec, bands } = readCall(mailNodes, opts);
  /** @type {Finding[]} */ const refusals = [];
  const sectionId = mailPageTopSectionId(nodes, sectionIdOption);
  const targets = degrade ? anchorTargets(nodes) : undefined;
  /** @type {unknown[]} */ const ids = [];
  for (let i = 0; i < nodes.length; i++) append(ids, nodes[i]?.id);
  const stacks = columnStacks(ids, bands);
  /** @type {string[]} */ const rows = [];
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    const gap = index > 0 && RULED.has(typeOf(node)) && RULED.has(typeOf(nodes[index - 1]))
      && index < stacks.length && stacks[index] === stacks[index - 1];
    append(rows, (gap ? CALLOUT_GAP : '') + renderRow(node, index, refusals, {
      sectionId, targets, pageUrl, note: (reason) =>
        report(fallbacks,
          { blockId: node?.id, ...(typeof reason === 'string' ? { kind: reason } : reason) }),
    }, pageUrl));
  }
  const html = OPEN + joinColumnRows(ids, rows, bands) + CLOSE;
  const { findings } = validateMailHtml(html, /** @type {MailSpec | undefined} */ (expectedSpec));
  if (refusals.length) {
    const finding = refusals[0], all = /** @type {Finding[]} */ ([]);
    for (let i = 0; i < refusals.length; i++) append(all, refusals[i]);
    for (let i = 0; i < findings.length; i++) append(all, findings[i]);
    throw refusal(finding.message, { __proto__: null, code: finding.code, finding, findings: all });
  }
  if (findings.length) throw refusal(findings[0].message, { __proto__: null, code: findings[0].code, findings });
  return html;
}

