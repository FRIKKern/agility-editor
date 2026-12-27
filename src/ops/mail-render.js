// Mail rows from flattened mail transform nodes. The nodes and options are read once per call as own data
// (mail-render-read.js) and rendered from those copies on built-ins taken at load.
import { fieldPath } from '../model/binding.js';
import { isMetric } from '../model/block-words.js';
import { standInWords } from '../model/stand-in-words.js';
import { ARTICLE_OPEN, PULL } from './mail-article.js';
import { renderContent, typeOf } from './mail-render-content.js';
import { flatTop } from './mail-column-top.js';
import { afterNumbers, columnStacks, joinColumnRows } from './mail-columns.js';
import { anchorTargets, isPageTopLink, mailPageTopSectionId, rowAnchor } from './mail-links.js';
import { cellOf, RULED } from './mail-cells.js';
import { COLUMN_GAP, endsOnPicture, NUMBERS_GAP, opensUnderPicture } from './mail-callout-gap.js';
import { CALLOUT_GAP, CLOSE, END_ROW, escape, OPEN, validateMailHtml, visible } from './mail-markup.js';
import {
  append, fieldsOf, isA, isRecord, MailRenderRefusal, once, opens as begins, paragraph, readCall, refusal, refuse,
  report, spreadOf,
} from './mail-render-read.js';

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
/** @import {Attachment} from './mail-attachments.js' */
/** @import {Row} from './mail-links.js' */
/** @typedef {import('./mail-links.js').MailFallback} MailFallback */

const record = (value) => isRecord(value) ? value : { __proto__: null };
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
  const given = (field?.placeholder ? undefined : field?.value) ?? binding.fallback;
  // An older block says the words the page draws of it: before those Email has, or in their place.
  const standIn = given == null ? standInWords({ ...content, type: typeOf(node) }) : undefined;
  const value = given ?? (standIn?.before ? undefined : standIn?.words || undefined);
  const target = rowAnchor(content, row);
  const cell = typeOf(node) === 'quote' && row.pictures ? PULL
    : cellOf(typeOf(node), isMetric({ ...content, type: 'callout' }));
  let body;
  try {
    body = (standIn?.before && standIn.words ? paragraph(standIn.words) : '')
      + renderContent(node, value, row, pageUrl);
  } catch (error) {
    if (!isA(MailRenderRefusal, error)) throw error;
    append(refusals, { code: error.code, path: `rows[${index}]`, message: error.message });
    // Keep the row's anchor and field markers while validating the other rows. This table is never returned.
    body = '<p></p>';
  }
  return `<tr><td data-block-id="${escape(id)}"${target}${cell}>${markers}${row.top ? flatTop(body) : body}${END_ROW}`;
}

/** Serialize flattened mail transform nodes in their supplied order. Invalid content throws before HTML is returned.
 * Stage 1 fallbacks are pushed to `fallbacks` so the preview can list them as differences from Web. The transform's
 * `bands` lay side-by-side blocks out as columns (mail-columns.js).
 * @param {MailNode[]} mailNodes @param {{ expectedSpec?: MailSpec, sectionId?: string, fallbacks?: MailFallback[],
 *   degradeAnchors?: boolean, pageUrl?: unknown, bands?: import('./mail-columns.js').MailBand[] }} [opts]
 * @param {Attachment[]} [pictures]
 * @returns {string}
 */
function render(mailNodes, opts = {}, pictures = undefined) {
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
    const stack = index < stacks.length ? stacks[index] : '', last = index > 0 ? rows[index - 1] : '';
    const same = index > 0 && index <= stacks.length && stack === stacks[index - 1];
    const ruled = same && RULED.has(typeOf(node)) && RULED.has(typeOf(nodes[index - 1]));
    // What opens a column, and what comes after the last, has 48 px over it and none of its own, or 32 after numbers:
    // columns beside each other carry that themselves (mail-columns.js). A callout and a quote keep what is in their
    // own cell. In a column a picture's own heading is right under it.
    const opens = !same && (stack !== '' || index > 0);
    const top = !RULED.has(typeOf(node)) && (opens || (same && stack !== '' && endsOnPicture(last)
      && typeOf(node) === 'heading'));
    const wide = opens && index > 0 && (stack === '' || begins(stack, 'below/'));
    const row = renderRow(node, index, refusals, {
      sectionId, targets, pageUrl, pictures, top, note: (reason) =>
        report(fallbacks,
          { blockId: node?.id, ...(typeof reason === 'string' ? { kind: reason } : reason) }),
    }, pageUrl);
    const gap = ruled || (same && endsOnPicture(last) && opensUnderPicture(row));
    const space = stack === '' && afterNumbers(stacks, rows, index) ? NUMBERS_GAP : COLUMN_GAP;
    append(rows, (wide ? space : gap ? CALLOUT_GAP : '') + row);
  }
  const html = (pictures ? ARTICLE_OPEN : OPEN) + joinColumnRows(ids, rows, bands) + CLOSE;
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

/** A standalone HTML checkpoint has no transport for attachments.
 * @param {MailNode[]} nodes @param {Parameters<typeof render>[1]} [options] */
export const renderMailHtml = (nodes, options) => render(nodes, options);

/** The preview and export both carry inline pictures with their checked table.
 * @param {MailNode[]} nodes @param {Parameters<typeof render>[1]} [options] */
export function renderMailArticle(nodes, options) {
  /** @type {Attachment[]} */ const attachments = [];
  return { html: render(nodes, options, attachments), attachments };
}
