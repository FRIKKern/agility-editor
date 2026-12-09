import { acceptsFieldValue, fieldPath, resolveBlockValue } from '../model/binding.js';
import { titleWords } from '../model/block-words.js';
import { noValueText } from '../model/bound-display.js';
import { copyData, isDataRecord } from '../model/intent.js';
import { isMailbox } from './mail-address.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {Record<string, unknown>} Data */
/** @typedef {string | { template: string, fallback: string }} Copy */
/** @typedef {{ from: string, replyTo?: string, listUnsubscribe?: string | readonly string[],
 *   subject?: Copy, preheader?: Copy, surface?: 'mail' | 'email' }} Options */

const SUBJECT_LIMIT = 78;
const MOBILE_LIMIT = 45;
const PREHEADER_LIMIT = 140;
const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const CONTROL = /[\x00-\x1f\x7f-\x9f\u2028\u2029]/u;
const REFERENCE = /\{\{([^{}]*)\}\}/g;
const LINK = new Set(['action', 'button', 'link']);
const MEDIA = new Set(['audio', 'embed', 'figure', 'image', 'media', 'video']);

const record = (value) => isDataRecord(value) ? value : {};
const join = (parts, separator) => parts.filter(Boolean).join(separator);
const scalar = (value) =>
  typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number' ? String(value) : undefined;

/** @param {string} code @param {string} path @param {string} message @returns {never} */
function refuse(code, path, message) {
  throw new OpRefused(code, `${path}: ${message}`, [{ code, path, message }]);
}

/** @param {unknown} value @param {string} path @returns {Data} */
function snapshot(value, path) {
  if (!isDataRecord(value)) refuse('mail-data', path, 'expected a plain data record');
  return copyData(value, path, (at, message) => refuse('mail-data', at, message));
}

/** @param {unknown} value @param {string} path */
function singleLine(value, path) {
  if (typeof value !== 'string' || CONTROL.test(value))
    refuse('mail-header-value', path, 'expected single-line text');
  return value;
}

/** @param {unknown} value @param {string} path */
function mailbox(value, path) {
  const address = singleLine(value, path);
  if (!isMailbox(address)) refuse('mail-address', path, 'expected one mailbox address');
  return address;
}

/** @param {unknown} value @param {string} path */
function unsubscribeUrl(value, path) {
  const url = singleLine(value, path);
  const invalid = () => refuse('mail-unsubscribe-url', path, 'expected a safe HTTPS or mailto URL');
  // \x22, not a bare double quote: an unpaired quote throws the no-colour check out of step.
  if (!acceptsFieldValue('url', url) || /[<>\x22]/.test(url)) return invalid();
  let decoded;
  try { decoded = decodeURIComponent(url); } catch { return invalid(); }
  if (CONTROL.test(decoded)) return invalid();
  const parsed = /^https:\/\/[^/?#]|^mailto:[^/?#]/i.test(url) ? new URL(url) : null;
  if (parsed?.protocol === 'https:' && !parsed.username && !parsed.password) return url;
  if (parsed?.protocol === 'mailto:' && !url.includes('#') && isMailbox(decodeURIComponent(parsed.pathname)))
    return url;
  return invalid();
}

/** @param {Data} fields @param {string} field @param {string} [fallback] */
function boundValue(fields, field, fallback) {
  return resolveBlockValue({ id: '', type: 'text', binding: { field, fallback } }, fields);
}

/** @param {unknown} copy @param {Data} fields @param {string} path */
function resolveCopy(copy, fields, path) {
  const spec = record(copy);
  const template = singleLine(typeof copy === 'string' ? copy : spec.template, path);
  const fallback = typeof copy === 'string' ? undefined : singleLine(spec.fallback, `${path}.fallback`);
  if (/\{\{|\}\}/.test(template.replace(REFERENCE, '')))
    refuse('mail-template', path, 'incomplete field reference');
  let missing = false;
  const text = template.replace(REFERENCE, (_, expression) => {
    const field = /^doc\.fields\.(.+)$/.exec(expression.trim())?.[1];
    if (!fieldPath(field)) refuse('mail-template', path, 'expected a safe doc.fields reference');
    const value = scalar(boundValue(fields, field));
    if (value !== undefined) return singleLine(value, path);
    missing = true;
    return '';
  });
  if (!missing) return text;
  return fallback ?? refuse('mail-template-field', path, 'missing field fallback');
}

/** @param {string} text @param {number} limit */
function budget(text, limit) {
  let sourceGraphemes = 0;
  let end = text.length;
  for (const { index } of GRAPHEMES.segment(text)) {
    if (sourceGraphemes === limit) end = index;
    sourceGraphemes++;
  }
  return { text: text.slice(0, end), graphemes: Math.min(sourceGraphemes, limit), sourceGraphemes, limit };
}

/** @param {number} count */
function spacer(count) {
  return {
    count,
    placement: /** @type {const} */ ('after-preheader'),
    html: count ? '<span aria-hidden="true" style="display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all">'
      + '&zwnj;&nbsp;'.repeat(count) + '</span>' : '',
  };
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

/** @param {Data} doc @param {Data} fields */
function plainText(doc, fields) {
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
      if (field && bound == null) return noValueText(field);
      const label = render(node.label ?? inline);
      return linked(label, bound ?? node.href ?? node.url ?? attrs.href);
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
    if (type === 'quote') return join([render(bound ?? inline), render(node.attribution)], '\n');
    const line = render(bound ?? inline ?? node.label);
    const mark = Array.isArray(node.marks) ? node.marks.find((item) => record(item).type === 'link') : undefined;
    return linked(line, node.href ?? record(record(mark).attrs).href ?? record(mark).href);
  }

  const list = doc.blocks ?? doc.sections;
  if (!Array.isArray(list)) refuse('mail-blocks', 'doc', 'expected blocks or sections');
  return blocks(list);
}

/** @param {unknown} doc */
function readDocument(doc) {
  const source = snapshot(doc, 'doc');
  const { fields = {} } = source;
  if (!isDataRecord(fields)) refuse('mail-data', 'doc.fields', 'expected a field record');
  return { source, fields };
}

/** Render Stage 1 `blocks` or `sections` in order. @param {unknown} doc */
export function renderMailPlainText(doc) {
  const { source, fields } = readDocument(doc);
  return plainText(source, fields);
}

/** Plan bare-mailbox headers, inbox copy and text/plain. Use `{{ doc.fields.path }}` or a whole-copy fallback.
 * Place the spacer before visible HTML.
 * @param {unknown} doc @param {Options} options
 */
export function planMailEnvelope(doc, options) {
  const { source, fields } = readDocument(doc);
  const { surface = 'mail', from, replyTo, listUnsubscribe = [], subject = '', preheader = '' } =
    snapshot(options, 'options');
  if (surface !== 'mail' && surface !== 'email') refuse('mail-surface', 'surface', 'expected mail or email');
  const sender = mailbox(from, 'from');
  const reply = replyTo === undefined ? undefined : mailbox(replyTo, 'replyTo');
  const urls = Array.isArray(listUnsubscribe) ? listUnsubscribe : [listUnsubscribe];
  const unsubscribe = urls.map((url, index) => `<${unsubscribeUrl(url, `listUnsubscribe[${index}]`)}>`).join(', ');
  const subjectCopy = budget(resolveCopy(subject, fields, 'subject'), SUBJECT_LIMIT);
  const preview = budget(resolveCopy(preheader, fields, 'preheader').replace(/\s+/gu, ' ').trim(), PREHEADER_LIMIT);

  /** @type {Finding[]} */ const warnings = [];
  if (subjectCopy.sourceGraphemes > MOBILE_LIMIT)
    warnings.push({ code: 'mail-subject-mobile', path: 'subject',
      message: `Mobile subject exceeds ${MOBILE_LIMIT} graphemes` });
  for (const [path, copy] of /** @type {const} */ ([['subject', subjectCopy], ['preheader', preview]])) {
    if (copy.sourceGraphemes > copy.limit)
      warnings.push({ code: 'mail-copy-truncated', path, message: `Cut at ${copy.limit} graphemes` });
  }
  return {
    surface: /** @type {const} */ ('mail'),
    headers: { From: sender, Subject: subjectCopy.text,
      ...(reply && { 'Reply-To': reply }), ...(unsubscribe && { 'List-Unsubscribe': unsubscribe }) },
    subject: { ...subjectCopy, mobileLimit: MOBILE_LIMIT },
    preheader: { ...preview, spacer: spacer(PREHEADER_LIMIT - preview.graphemes) },
    multipart: { contentType: 'multipart/alternative',
      plainText: { contentType: 'text/plain', charset: 'UTF-8', body: plainText(source, fields) } },
    warnings,
  };
}
