// The message's text/plain part: each block's words in order, a link's address after its label, a bound field's
// value (or its no-value words), and a cycle between fields refused. Its helpers serve the envelope too.
import { acceptsFieldValue, fieldPath, resolveBlockValue } from '../model/binding.js';
import { attributionLine, titleWords } from '../model/block-words.js';
import { noValueText } from '../model/bound-display.js';
import { isDataRecord } from '../model/intent.js';
import { FORM_NOTE, mailFormWords } from './mail-form.js';
import { relativeMailUrl } from './mail-markup.js';
import { OpRefused } from './place.js';

/** @typedef {Record<string, unknown>} Data */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

export const CONTROL = /[\x00-\x1f\x7f-\x9f\u2028\u2029]/u;
const LINK = new Set(['action', 'button', 'link']);
const MEDIA = new Set(['audio', 'embed', 'figure', 'image', 'media', 'video']);

export const record = (value) => isDataRecord(value) ? value : {};
export const join = (parts, separator) => parts.filter(Boolean).join(separator);
export const scalar = (value) =>
  typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number' ? String(value) : undefined;

/** @param {string} code @param {string} path @param {string} message @returns {never} */
export function refuse(code, path, message) {
  throw new OpRefused(code, `${path}: ${message}`, [{ code, path, message }]);
}

/** @param {Data} fields @param {string} field @param {string} [fallback] */
export function boundValue(fields, field, fallback) {
  return resolveBlockValue({ id: '', type: 'text', binding: { field, fallback } }, fields);
}

/** @param {string} label @param {unknown} href */
function linked(label, href) {
  if (typeof href !== 'string' || !href || /[\s\\]/u.test(href) || CONTROL.test(href) || href.startsWith('//'))
    return label;
  if (!acceptsFieldValue('url', href) && /^[^/?#]*:/.test(href)) return label;
  const text = label.trim();
  if (!text) return href;
  const end = label.trimEnd().length;
  return text === href ? label : `${label.slice(0, end)} (${href})${label.slice(end)}`;
}

/** @param {Data} doc @param {Data} fields @param {FieldTitles} [titles] */
export function plainText(doc, fields, titles) {
  const active = new Set();

  /** @param {unknown} value @returns {string} */
  function render(value) {
    if (Array.isArray(value)) return value.map(render).join('');
    if (!isDataRecord(value)) return scalar(value)?.replace(/\r\n?/g, '\n') ?? '';
    const binding = record(value.binding);
    if (typeof binding.field !== 'string' || !fieldPath(binding.field)) return nodeText(value);
    const field = binding.field;
    if (active.has(field)) refuse('mail-binding-cycle', 'doc.blocks', 'cyclic field reference');
    active.add(field);
    try {
      const fallback = typeof binding.fallback === 'string' ? binding.fallback : undefined;
      return nodeText(value, boundValue(fields, field, fallback), field);
    } finally { active.delete(field); }
  }

  function blocks(list, separator = '\n\n') {
    return Array.isArray(list) ? join(list.map((item) => render(item).trim()), separator) : '';
  }

  /** @param {Data} node @param {unknown} [bound] @param {string} [field] */
  function nodeText(node, bound, field) {
    const { content, text, slots } = node;
    const type = typeof node.type === 'string' ? node.type : '';
    const attrs = record(node.attrs);
    const inline = text ?? node.value ?? node.inline ?? node.runs ?? node.children ?? content;
    if (LINK.has(type)) {
      const words = field && bound == null ? noValueText(field, titles) : '';
      const href = node.href ?? node.url ?? attrs.href;
      const link = (label, url) => type !== 'link' && relativeMailUrl(url) ? label : linked(label, url);
      if (field && record(node.binding).mode === 'text') return link(words || render(bound), href);
      return words || link(render(node.label ?? inline), bound ?? href);
    }
    if (type === 'form') {
      const { title, intro, fields, href } = mailFormWords(node, doc.pageUrl);
      return join([title, intro, ...fields, linked(FORM_NOTE, href)], '\n');
    }
    if (MEDIA.has(type)) {
      const media = record(bound), child = record(node.child), data = record(content);
      return join([render(media.alt ?? node.alt ?? data.alt ?? child.alt),
        render(node.caption ?? media.caption ?? data.caption ?? child.caption)], '\n');
    }
    const numbered = type === 'ordered-list' || type === 'orderedList';
    if (numbered || type === 'list' || type === 'bullet-list' || type === 'bulletList') {
      const items = bound ?? node.items ?? node.blocks ?? content;
      const ordered = numbered || node.ordered === true;
      const start = Number.isSafeInteger(attrs.start) ? Number(attrs.start) : 1;
      return Array.isArray(items) ? join(items.map((item, index) => {
        const text = render(item).trim();
        const marker = ordered ? `${index + start}. ` : '- ';
        return text ? marker + text.replace(/\n/g, `\n${' '.repeat(marker.length)}`) : '';
      }), '\n') : render(items);
    }
    if (type === 'cards' && Array.isArray(node.items))
      return blocks(node.items.map((item) => ({ ...record(item), type: 'card' })));
    if (type === 'callout') {
      const body = render(bound ?? inline);
      return join([render(titleWords(node.title)),
        bound != null || body.trim() ? body : render(content).trim() || render(record(slots).body)], '\n');
    }
    if (type === 'hero' || type === 'card' || type === 'cards' || isDataRecord(slots)) {
      const slot = record(slots);
      return join([render(bound ?? node.heading ?? node.title ?? slot.title),
        render(node.text ?? node.body ?? content ?? slot.body),
        render({ ...record(node.media ?? slot.media), type: 'image' }),
        render({ ...record(node.action ?? slot.action), type: 'action' })], '\n');
    }
    const item = type === 'list-item' || type === 'listItem';
    const children = node.blocks ?? (type === 'doc' || item ? content : undefined);
    if (Array.isArray(children)) return blocks(children, item ? '\n' : '\n\n');
    if (type === 'heading') return render(bound ?? node.heading ?? inline ?? node.label);
    if (type === 'quote') {
      const by = render(node.attribution);
      return join([render(bound ?? inline), by && attributionLine(by)], '\n');
    }
    const line = render(bound ?? inline ?? node.label);
    const mark = Array.isArray(node.marks) ? node.marks.find((item) => record(item).type === 'link') : undefined;
    return linked(line, node.href ?? record(record(mark).attrs).href ?? record(mark).href);
  }

  const list = doc.blocks ?? doc.sections;
  if (!Array.isArray(list)) refuse('mail-blocks', 'doc', 'expected blocks or sections');
  return blocks(list);
}
