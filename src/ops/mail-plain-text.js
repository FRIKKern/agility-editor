// The message's text/plain part: each block's words in order, a bound field's value (or its no-value words), and a
// cycle between fields refused. Its helpers serve the envelope too. It says what the HTML says (mail-render.js), by
// the same rules: a list keeps its nested and task items with the same markers (list-items.js); a link keeps its
// address only where a reader can open it from the message, so a fragment or a relative address (a website-only
// link) reads as its words. An Action with no address yet is left out.
import { acceptsFieldValue, fieldPath, resolveBlockValue } from '../model/binding.js';
import { attributionLine, titleWords } from '../model/block-words.js';
import { noValueText } from '../model/bound-display.js';
import { isDataRecord } from '../model/intent.js';
import { listLines, listOf } from '../model/list-items.js';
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

/** The words, with the address after them where a reader can open it from the message. @param {string} label
 * @param {unknown} href */
function linked(label, href) {
  if (typeof href !== 'string' || !href || /[\s\\]/u.test(href) || CONTROL.test(href) || href.startsWith('//'))
    return label;
  if (href.startsWith('#') || relativeMailUrl(href)) return label;
  if (!acceptsFieldValue('url', href) && /^[^/?#]*:/.test(href)) return label;
  const text = label.trim();
  if (!text) return href;
  const end = label.trimEnd().length;
  return text === href ? label : `${label.slice(0, end)} (${href})${label.slice(end)}`;
}

/** A saved list's lines, as the HTML draws them; nested items two spaces further in. @param {Data} node */
function listText(node) {
  const list = listOf(node);
  return list ? listLines(list).map(({ indent, marker, text }) =>
    '  '.repeat(indent) + (text ? `${marker} ${text}` : marker)).join('\n') : '';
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
    if (type === 'section') return blocks(node.blocks);
    if (LINK.has(type)) {
      const words = field && bound == null ? noValueText(field, titles) : '';
      const href = node.href ?? node.url ?? attrs.href;
      if (field && record(node.binding).mode === 'text') return linked(words || render(bound), href);
      if (words) return words;
      const url = bound ?? href;
      // An Action with no address yet is left out of the email, so its words are too.
      return type !== 'link' && (url == null || url === '') ? '' : linked(render(node.label ?? inline), url);
    }
    if (type === 'form') {
      const { title, intro, fields, href } = mailFormWords(node, doc.pageUrl);
      return join([title, intro, ...fields, linked(FORM_NOTE, href)], '\n');
    }
    if (MEDIA.has(type)) {
      const media = record(bound), child = record(node.child), data = record(content);
      // A picture's alt says it is one, "[Image: …]", as a reader can't see it here. A decorative one says nothing.
      const alt = [node, data, child].some(({ decorative: d }) => d === true || d === 'yes') ? ''
        : render(media.alt ?? node.alt ?? data.alt ?? child.alt).trim();
      return join([alt && (type === 'image' || type === 'figure' ? `[Image: ${alt}]` : alt),
        render(node.caption ?? media.caption ?? data.caption ?? child.caption)], '\n');
    }
    if (type === 'list' && bound == null && Array.isArray(node.items) && !node.items.some((item) => record(item).type))
      return listText(node);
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
