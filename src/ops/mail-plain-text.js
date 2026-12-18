// The message's text/plain part: each block's words in order, a bound field's value (or its no-value words), and a
// cycle between fields refused. Its helpers serve the envelope too. It says what the HTML says (mail-render.js), by
// the same rules: a list keeps its nested and task items with the same markers (list-items.js); a link keeps its
// address only where a reader can open it from the message, so a fragment or a relative address (a website-only
// link) reads as its words, a link to the top of the page is left out, and so is an Action with no address yet.
// The document, fields and titles are read once per call as own data (mail-plain-read.js), and every built-in is
// taken at load: no live array, string or set member, no spread or destructuring of what the caller gave.
import { acceptsFieldValue, fieldPath, resolveBlockValue } from '../model/binding.js';
import { attributionLine, titleWords } from '../model/block-words.js';
import { noValueText } from '../model/bound-display.js';
import { isDataRecord } from '../model/intent.js';
import { listLines, listOf } from '../model/list-items.js';
import { FORM_NOTE, mailFormWords } from './mail-form.js';
import { relativeMailUrl } from './mail-markup.js';
import { OpRefused } from './place.js';
import { append, blank, construct, cut, enter, holds, isList, keys, leave, lines, matches, put, repeat, setOf,
  snapshot, startsWith, trimmed, trimmedEnd } from './mail-plain-read.js';

/** @typedef {Record<string, unknown>} Data */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

export const CONTROL = /[\x00-\x1f\x7f-\x9f\u2028\u2029]/u;
const LINK = setOf(['action', 'button', 'link']);
const MEDIA = setOf(['audio', 'embed', 'figure', 'image', 'media', 'video']);
const SPACE_OR_SLASH = /[\s\\]/u, SCHEME = /^[^/?#]*:/, isSafeInteger = Number.isSafeInteger;
const SavedSet = Set, apply = Reflect.apply;

/** The value when it is a record, else a fresh one with no prototype. @param {unknown} value @returns {Data} */
export const record = (value) => isDataRecord(value) ? /** @type {Data} */ (value) : blank();
/** The parts that say something, joined. @param {readonly unknown[]} parts @param {string} separator */
export function join(parts, separator) {
  let out = '', first = true;
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    out += (first ? '' : separator) + parts[i];
    first = false;
  }
  return out;
}
/** @param {unknown} value */
export const scalar = (value) =>
  typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number' ? '' + value : undefined;

/** @param {string} code @param {string} path @param {string} message @returns {never} */
export function refuse(code, path, message) {
  const detail = blank();
  put(detail, 'code', code), put(detail, 'path', path), put(detail, 'message', message);
  throw construct(OpRefused, [code, `${path}: ${message}`, [detail]]);
}

/** @param {Data} fields @param {string} field @param {string} [fallback] */
export function boundValue(fields, field, fallback) {
  const binding = blank(), block = blank();
  put(binding, 'field', field), put(binding, 'fallback', fallback);
  put(block, 'id', ''), put(block, 'type', 'text'), put(block, 'binding', binding);
  return resolveBlockValue(/** @type {import('../model/binding.js').BindingBlock} */ (/** @type {unknown} */ (block)),
    fields);
}

/** A block's anchor slug, as mail-links.js reads it. @param {unknown} block */
const anchorOf = (block) => record(record(block).anchor).slug ?? record(block).anchor;

/** The words, with the address after them where a reader can open it from the message. @param {string} label
 * @param {unknown} href @param {string} [top] the section's fragment, when it links to the top of the page */
function linked(label, href, top) {
  if (typeof href !== 'string' || !href || matches(SPACE_OR_SLASH, href) || matches(CONTROL, href)
    || startsWith(href, '//')) return label;
  if (href === '#' || href === top) return '';
  if (startsWith(href, '#') || relativeMailUrl(href)) return label;
  if (!acceptsFieldValue('url', href) && matches(SCHEME, href)) return label;
  const text = trimmed(label);
  if (!text) return href;
  const end = trimmedEnd(label).length;
  return text === href ? label : `${cut(label, 0, end)} (${href})${cut(label, end)}`;
}

/** A saved list's lines, as the HTML draws them; nested items two spaces further in. @param {Data} node */
function listText(node) {
  const list = listOf(node);
  if (!list) return '';
  const all = listLines(list);
  let out = '';
  for (let i = 0; i < all.length; i++) {
    const line = all[i], text = line.text, marker = line.marker;
    out += (i ? '\n' : '') + repeat('  ', line.indent) + (text ? `${marker} ${text}` : marker);
  }
  return out;
}

/** The record's own data with `type` set, as a fresh record. @param {unknown} value @param {string} type */
function typed(value, type) {
  const from = record(value), names = keys(from), out = blank();
  for (let i = 0; i < names.length; i++) put(out, names[i], from[names[i]]);
  put(out, 'type', type);
  return out;
}

/** @param {unknown} source @param {unknown} givenFields @param {FieldTitles} [givenTitles] */
export function plainText(source, givenFields, givenTitles) {
  const own = snapshot(), doc = record(own(source)), fields = record(own(givenFields));
  const copied = own(givenTitles);
  const titles = /** @type {FieldTitles | undefined} */ (isList(copied) ? copied : undefined);
  const active = construct(SavedSet, []);
  /** @type {string | undefined} */ let top;

  /** @param {unknown} value @returns {string} */
  function render(value) {
    if (isList(value)) {
      let out = '';
      for (let i = 0; i < value.length; i++) out += render(value[i]);
      return out;
    }
    if (!isDataRecord(value)) return lines(scalar(value) ?? '');
    const binding = record(value.binding), field = binding.field;
    if (typeof field !== 'string' || !fieldPath(field)) return nodeText(value);
    if (holds(active, field)) refuse('mail-binding-cycle', 'doc.blocks', 'cyclic field reference');
    enter(active, field);
    try {
      const fallback = typeof binding.fallback === 'string' ? binding.fallback : undefined;
      return nodeText(value, boundValue(fields, field, fallback), field);
    } finally { leave(active, field); }
  }

  /** @param {unknown} list @param {string} [separator] */
  function blocks(list, separator = '\n\n') {
    if (!isList(list)) return '';
    /** @type {string[]} */ const parts = [];
    for (let i = 0; i < list.length; i++) append(parts, trimmed(render(list[i])));
    return join(parts, separator);
  }

  /** A section's blocks, where a link to its id is a link to the top of the page (unless a block takes the id).
   * @param {Data} section */
  function sectionText(section) {
    const outer = top, id = section.id, list = section.blocks;
    let taken = false;
    if (isList(list)) for (let i = 0; i < list.length && !taken; i++) taken = anchorOf(list[i]) === id;
    top = typeof id === 'string' && id && !taken ? `#${id}` : undefined;
    try { return blocks(list); } finally { top = outer; }
  }

  /** @param {Data} node @param {unknown} [bound] @param {string} [field] */
  function nodeText(node, bound, field) {
    const content = node.content, text = node.text, slots = node.slots;
    const type = typeof node.type === 'string' ? node.type : '';
    const attrs = record(node.attrs);
    const inline = text ?? node.value ?? node.inline ?? node.runs ?? node.children ?? content;
    if (type === 'section') return sectionText(node);
    if (holds(LINK, type)) {
      const words = field && bound == null ? noValueText(field, titles) : '';
      const href = node.href ?? node.url ?? attrs.href;
      if (field && record(node.binding).mode === 'text') return linked(words || render(bound), href, top);
      if (words) return words;
      const url = bound ?? href;
      // An Action with no address yet is left out of the email, so its words are too.
      return type !== 'link' && (url == null || url === '') ? '' : linked(render(node.label ?? inline), url, top);
    }
    if (type === 'form') {
      const form = mailFormWords(node, doc.pageUrl), named = form.fields;
      /** @type {unknown[]} */ const parts = [form.title, form.intro];
      for (let i = 0; i < named.length; i++) append(parts, named[i]);
      append(parts, linked(FORM_NOTE, form.href));
      return join(parts, '\n');
    }
    if (holds(MEDIA, type)) {
      const media = record(bound), child = record(node.child), data = record(content);
      // A picture's alt says it is one, "[Image: …]", as a reader can't see it here. A decorative one says nothing.
      const decorative = (/** @type {unknown} */ d) => d === true || d === 'yes';
      const alt = decorative(node.decorative) || decorative(data.decorative) || decorative(child.decorative) ? ''
        : trimmed(render(media.alt ?? node.alt ?? data.alt ?? child.alt));
      return join([alt && (type === 'image' || type === 'figure' ? `[Image: ${alt}]` : alt),
        render(node.caption ?? media.caption ?? data.caption ?? child.caption)], '\n');
    }
    if (type === 'list' && bound == null && isList(node.items) && !typedItem(node.items)) return listText(node);
    const numbered = type === 'ordered-list' || type === 'orderedList';
    if (numbered || type === 'list' || type === 'bullet-list' || type === 'bulletList') {
      const items = bound ?? node.items ?? node.blocks ?? content;
      if (!isList(items)) return render(items);
      const ordered = numbered || node.ordered === true;
      const start = apply(isSafeInteger, undefined, [attrs.start]) ? /** @type {number} */ (attrs.start) : 1;
      /** @type {string[]} */ const parts = [];
      for (let i = 0; i < items.length; i++) {
        const words = trimmed(render(items[i])), marker = ordered ? `${i + start}. ` : '- ';
        append(parts, words ? marker + lines(words, repeat(' ', marker.length)) : '');
      }
      return join(parts, '\n');
    }
    if (type === 'cards' && isList(node.items)) {
      /** @type {Data[]} */ const cards = [];
      for (let i = 0; i < node.items.length; i++) append(cards, typed(node.items[i], 'card'));
      return blocks(cards);
    }
    if (type === 'callout') {
      const body = render(bound ?? inline);
      return join([render(titleWords(node.title)), bound != null || trimmed(body) ? body
        : trimmed(render(content)) || render(record(slots).body)], '\n');
    }
    if (type === 'hero' || type === 'card' || type === 'cards' || isDataRecord(slots)) {
      const slot = record(slots);
      return join([render(bound ?? node.heading ?? node.title ?? slot.title),
        render(node.text ?? node.body ?? content ?? slot.body),
        render(typed(node.media ?? slot.media, 'image')), render(typed(node.action ?? slot.action, 'action'))], '\n');
    }
    const item = type === 'list-item' || type === 'listItem';
    const children = node.blocks ?? (type === 'doc' || item ? content : undefined);
    if (isList(children)) return blocks(children, item ? '\n' : '\n\n');
    if (type === 'heading') return render(bound ?? node.heading ?? inline ?? node.label);
    if (type === 'quote') {
      const by = render(node.attribution);
      return join([render(bound ?? inline), by && attributionLine(by)], '\n');
    }
    const line = render(bound ?? inline ?? node.label), mark = record(linkMark(node.marks));
    return linked(line, node.href ?? record(mark.attrs).href ?? mark.href, top);
  }

  const list = doc.blocks ?? doc.sections;
  if (!isList(list)) refuse('mail-blocks', 'doc', 'expected blocks or sections');
  return doc.type === 'section' ? sectionText(doc) : blocks(list);
}

/** Whether some item is a record with a type. @param {unknown[]} items */
function typedItem(items) {
  for (let i = 0; i < items.length; i++) if (record(items[i]).type) return true;
  return false;
}

/** The first mark whose type is link. @param {unknown} marks */
function linkMark(marks) {
  if (isList(marks)) for (let i = 0; i < marks.length; i++) if (record(marks[i]).type === 'link') return marks[i];
  return undefined;
}
