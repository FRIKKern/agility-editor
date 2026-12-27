// The message's text/plain part: each block's words in order, a bound field's value (or its no-value words), and a
// cycle between fields refused. Its helpers serve the envelope too. It says what the HTML says (mail-render.js), by
// the same rules: a block's words come from the keys the HTML reads, in its order, and a piece in them says its own
// words alone (`slot`); a list keeps its nested and task items with the same markers (list-items.js); a link keeps its
// address only where a reader can open it from the message, so a fragment or a relative address (a website-only
// link) reads as its words. An Action with no address yet is left out.
// The document, fields and titles are read once per call as own data (mail-plain-read.js), and every built-in is
// taken at load: no live array, string or set member, no spread or destructuring of what the caller gave. Reading
// and rendering share one budget and depth cap per call (mail-plain-read.js).
import { fieldPath } from '../model/binding.js';
import { attributionLine, titleWords } from '../model/block-words.js';
import { noValueText } from '../model/bound-display.js';
import { isDataRecord } from '../model/intent.js';
import { runValue } from '../model/run-value.js';
import { standInWords } from '../model/stand-in-words.js';
import { FORM_NOTE, mailFormWords } from './mail-form.js';
import { addressOf, boundValue, CONTROL, join, LINK, linked, listText, record, scalar, typed }
  from './mail-plain-parts.js';
import { OpRefused } from './place.js';
import { append, blank, charge, construct, enter, holds, isList, leave, lines, once, put, repeat, setOf, snapshot,
  steps, titlesOf, trimmed, weightOf } from './mail-plain-read.js';

/** @typedef {import('./mail-plain-parts.js').Data} Data */

export { boundValue, CONTROL };
const MEDIA = setOf(['audio', 'embed', 'figure', 'image', 'media', 'video']);
/** Blocks of words alone, and the ones among them that may have a title and a body slot. */
const WORDS = setOf(['body', 'field-bound', 'heading', 'paragraph', 'quote', 'rich-text', 'text']);
const PROSE = setOf(['body', 'paragraph', 'rich-text', 'text']);
/** Blocks that say something without words of their own. */
const PARTS = setOf(['action', 'audio', 'button', 'bullet-list', 'bulletList', 'callout', 'card', 'cards', 'embed',
  'figure', 'form', 'hero', 'image', 'link', 'list', 'media', 'ordered-list', 'orderedList', 'video']);
/** What the HTML doesn't read in a card of several, and in a card's picture and action. */
const UNREAD_CARD = Object.freeze({ __proto__: null, binding: true });
const UNREAD_MEDIA = Object.freeze({ __proto__: null, binding: true, child: true });
const UNREAD_ACTION = Object.freeze({ __proto__: null, binding: true, text: true, content: true });
const isSafeInteger = Number.isSafeInteger, SavedSet = Set, apply = Reflect.apply;

/** @param {string} code @param {string} path @param {string} message @returns {never} */
export function refuse(code, path, message) {
  const detail = blank();
  put(detail, 'code', code), put(detail, 'path', path), put(detail, 'message', message);
  throw construct(OpRefused, [code, `${path}: ${message}`, [detail]]);
}

/** @param {unknown} source @param {unknown} givenFields @param {unknown} [givenTitles] */
export function plainText(source, givenFields, givenTitles) {
  const spent = steps(), own = snapshot(spent), doc = record(own(source)), fields = record(own(givenFields));
  const titles = titlesOf(own(givenTitles));
  const active = construct(SavedSet, []), bound = once((field, fallback) => boundValue(fields, field, fallback));
  let level = 0;

  /** Each render is a step, and its nesting is held to the depth cap. @param {unknown} value @returns {string} */
  function render(value) {
    charge(spent, 1, ++level);
    try { return rendered(value); } finally { level--; }
  }

  /** @param {unknown} value @returns {string} */
  function rendered(value) {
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
      return nodeText(value, bound(field, fallback), field);
    } finally { leave(active, field); }
  }

  /** A list groups links by each part's address.
   * @param {unknown} value @param {boolean} [rich] @param {Data} [part] @returns {string} */
  function slot(value, rich = false, part) {
    charge(spent, 1, ++level);
    try { return said(value, rich, part); } finally { level--; }
  }

  /** @param {unknown} value @param {boolean} rich @param {Data} [part] @returns {string} */
  function said(value, rich, part) {
    if (isList(value)) {
      let out = '', words = '', href;
      const finish = () => href && trimmed(words) ? linked(words, href) : words;
      for (let i = 0; i < value.length; i++) {
        const item = blank(), line = slot(value[i], rich, item);
        if (item.href !== href) { out += finish(); words = ''; }
        href = item.href;
        words += line;
      }
      return out + finish();
    }
    if (!isDataRecord(value)) return rich && typeof value !== 'string' ? '' : lines(scalar(value) ?? '');
    const node = /** @type {Data} */ (value), type = typeof node.type === 'string' ? node.type : '';
    const words = !rich ? node.text ?? node.content : node.heading ?? node.text ?? node.content ?? node.inline
      ?? node.runs ?? node.children ?? runValue(type, node.value);
    const inner = node.blocks ?? (type === 'doc' ? words : undefined);
    if (isList(inner)) return blocks(inner, '\n\n', (each) => slot(each, rich));
    if (words == null) {
      // The HTML refuses such a piece outside a callout and a list; a block or a field still says what it does alone.
      return rich || node.text === null || node.content === null
        || !(holds(PARTS, type) || typeof record(node.binding).field === 'string') ? '' : render(node);
    }
    const line = slot(words, rich);
    if (part) { part.href = addressOf(node, type, spent, line); return line; }
    return trimmed(line) ? linked(line, addressOf(node, type, spent)) : line;
  }

  /** The words of a callout: its `text`, else its `content`. @param {Data} node */
  function body(node) {
    const text = slot(node.text, true);
    if (trimmed(text)) return text;
    const content = slot(node.content, true);
    return trimmed(content) ? content : '';
  }

  /** @param {unknown} list @param {string} [separator] @param {(value: unknown) => string} [say] */
  function blocks(list, separator = '\n\n', say = render) {
    if (!isList(list)) return '';
    /** @type {string[]} */ const parts = [];
    for (let i = 0; i < list.length; i++) append(parts, trimmed(say(list[i])));
    return join(parts, separator);
  }

  /** @param {Data} node @param {unknown} [bound] @param {string} [field] @returns {string} */
  function nodeText(node, bound, field) {
    const content = node.content, slots = record(node.slots), attrs = record(node.attrs);
    const type = typeof node.type === 'string' ? node.type : '', words = node.text ?? content;
    if (type === 'section') return blocks(node.blocks);
    if (holds(LINK, type)) {
      const none = field && bound == null ? (charge(spent, titles.length, level), noValueText(field, titles)) : '';
      const href = node.href ?? node.url ?? attrs.href;
      if (field && record(node.binding).mode === 'text') return linked(none || slot(bound), href);
      if (none) return none;
      const url = bound ?? href;
      const label = type !== 'action' ? node.label ?? words : typeof node.text === 'string' ? node.text : node.label;
      // An Action with no address yet is left out of the email, so its words are too.
      return type !== 'link' && (url == null || url === '') ? '' : linked(slot(label), url);
    }
    if (type === 'form') {
      charge(spent, weightOf(node), level);
      const form = mailFormWords(node, doc.pageUrl), named = form.fields;
      charge(spent, named.length, level);
      /** @type {unknown[]} */ const parts = [form.title, form.intro];
      for (let i = 0; i < named.length; i++) append(parts, named[i]);
      append(parts, linked(FORM_NOTE, form.href));
      return join(parts, '\n');
    }
    if (holds(MEDIA, type)) {
      const child = record(node.child), alt = record(bound).alt ?? node.alt ?? child.alt;
      // A picture's alt says it is one, "[Image: …]", as a reader can't see it here. A decorative one says nothing.
      const decorative = (/** @type {unknown} */ d) => d === true || d === 'yes';
      const name = typeof alt !== 'string' || decorative(node.decorative ?? child.decorative) ? ''
        : trimmed(lines(alt));
      return join([name && (type === 'image' || type === 'figure' ? `[Image: ${name}]` : name),
        slot(node.caption ?? child.caption)], '\n');
    }
    if (type === 'list' && bound == null) {
      return listText(node, spent, (each) => slot(each, true), (each) => blocks(each, '\n'));
    }
    const numbered = type === 'ordered-list' || type === 'orderedList';
    if (numbered || type === 'list' || type === 'bullet-list' || type === 'bulletList') {
      const items = bound ?? node.items ?? node.blocks ?? content;
      if (!isList(items)) return slot(items);
      const ordered = numbered || node.ordered === true;
      const start = apply(isSafeInteger, undefined, [attrs.start]) ? /** @type {number} */ (attrs.start) : 1;
      /** @type {string[]} */ const parts = [];
      for (let i = 0; i < items.length; i++) {
        const said = trimmed(type === 'list' ? slot(items[i]) : render(items[i]));
        const marker = ordered ? `${i + start}. ` : '- ';
        append(parts, said ? marker + lines(said, repeat(' ', marker.length)) : '');
      }
      return join(parts, '\n');
    }
    if (type === 'cards' && isList(node.items)) {
      /** @type {Data[]} */ const cards = [];
      charge(spent, node.items.length, level);
      for (let i = 0; i < node.items.length; i++) append(cards, typed(node.items[i], 'card', spent, UNREAD_CARD));
      return blocks(cards);
    }
    if (type === 'callout') {
      return join([slot(titleWords(node.title)), bound != null ? slot(bound)
        : body(node) || (typeof slots.body === 'string' ? slot(slots.body) : '')], '\n');
    }
    if (type === 'hero' || type === 'card' || type === 'cards') {
      return join([slot(bound ?? node.heading ?? node.title ?? slots.title),
        slot(node.text ?? node.body ?? content ?? slots.body),
        render(typed(node.media ?? slots.media, 'image', spent, UNREAD_MEDIA)),
        render(typed(node.action ?? slots.action, 'button', spent, UNREAD_ACTION))], '\n');
    }
    const item = type === 'list-item' || type === 'listItem', prose = holds(PROSE, type);
    const children = holds(WORDS, type) ? undefined : node.blocks ?? (type === 'doc' || item ? content : undefined);
    if (isList(children)) return blocks(children, item ? '\n' : '\n\n');
    // The HTML is of the message's own blocks, not of blocks inside them.
    const older = bound == null && level === 1 ? standInWords(node) : undefined;
    const instead = older && !older.before && older.words, first = older?.before ? lines(older.words) : '';
    const held = type === 'heading' ? node.heading ?? words : undefined;
    const line = slot(bound ?? (instead || (type === 'heading' ? held ?? node.label
      : words ?? (prose ? slots.body : undefined))), bound == null && typeof (held ?? '') === 'object');
    const title = prose ? trimmed(slot(node.title)) : '', by = type === 'quote' ? slot(node.attribution) : '';
    const href = trimmed(line) ? addressOf(node, type, spent) : undefined;
    return join([first, title, linked(line, href), trimmed(by) && attributionLine(by)], '\n');
  }

  const list = doc.blocks ?? doc.sections;
  if (!isList(list)) refuse('mail-blocks', 'doc', 'expected blocks or sections');
  return blocks(list);
}
