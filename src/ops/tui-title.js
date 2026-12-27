// A pane's title and lines: own data, each object described once per call, built-ins taken at load. A list hole, a
// bad length, a throwing trap or a revoked proxy throws a fresh TypeError.
import { typeName } from '../model/block-type-name.js';
import { formName } from '../model/form-words.js';
import { listOf } from '../model/list-items.js';
import { richText } from '../model/rich-text.js';
import { paneDetail } from './tui-detail.js';

const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys, protoOf = Reflect.getPrototypeOf;
const describe = Reflect.getOwnPropertyDescriptor, define = Reflect.defineProperty, hasOwn = Object.hasOwn;
const isArray = Array.isArray, isSafe = Number.isSafeInteger, SavedTypeError = TypeError, toText = String;
const exec = RegExp.prototype.exec, trim = String.prototype.trim, charCode = String.prototype.charCodeAt;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const segment = Intl.Segmenter.prototype.segment, segments = apply(segment, GRAPHEMES, ['']);
const segmentsOf = /** @type {any} */ (protoOf(segments))[Symbol.iterator];
const nextSegment = /** @type {any} */ (protoOf(apply(segmentsOf, segments, []))).next;
// As block-words.js's hasText.
const WORDS = /[^\s\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}\p{Mark}⠀]/u;
const HEX = '0123456789abcdef', MAX = 0xffffffff;

/** @param {string} message @returns {never} */
const refuse = (message) => { throw construct(SavedTypeError, [`tui-title: ${message}`]); };

/** Plain data: no prototype setter runs. @param {object} target @param {string | number} key @param {unknown} value */
const put = (target, key, value) => define(target, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value,
  enumerable: true, writable: true, configurable: true }));

/** @param {unknown} value @returns {value is string} */
export const hasText = (value) => typeof value === 'string' && apply(exec, WORDS, [value]) !== null;

/** @param {readonly unknown[]} values @returns {string | undefined} */
function firstText(values) {
  for (let i = 0; i < values.length; i++) if (hasText(values[i])) return /** @type {string} */ (values[i]);
}

/** @param {string} text */
const trimmed = (text) => apply(trim, text, []);
/** @param {string} key */
const isIndex = (key) => isSafe(+key) && +key >= 0 && +key < MAX && '' + +key === key;

/** @param {object} value */
function listKind(value) {
  try {
    return isArray(value);
  } catch {
    return refuse('a revoked proxy');
  }
}

/** A record's enumerable data, or a list's dense items; a message for a bad length or a hole. @param {object} value
 * @param {boolean} list */
function ownPass(value, list) {
  const keys = ownKeys(value);
  /** @type {any} */ const data = { __proto__: null };
  let length = -1, count = 0;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key !== 'string' || (list && key !== 'length' && !isIndex(key))) continue;
    const field = describe(value, key);
    if (field === undefined) continue;
    if (list && key === 'length') length = hasOwn(field, 'value') ? field.value : -1;
    else {
      if (list) count++;
      if (hasOwn(field, 'value') && field.enumerable === true) put(data, key, field.value);
    }
  }
  if (!list) return data;
  if (!isSafe(length) || length < 0 || length > MAX) return 'no own list length';
  /** @type {unknown[]} */ const items = [];
  for (let i = 0; i < count && i < length; i++) {
    if (!hasOwn(data, '' + i)) count = -1;
    else put(items, i, data[i]);
  }
  return items.length === length ? items : 'a list with a hole';
}

/** @typedef {Map<object, any>} Reads */

/** Own data, read once per call. @param {Reads} reads @param {unknown} value @returns {any} */
function own(reads, value) {
  if (value === null || typeof value !== 'object') return null;
  if (apply(mapHas, reads, [value])) return apply(mapGet, reads, [value]);
  const list = listKind(value);
  let data;
  try {
    data = ownPass(value, list);
  } catch {
    refuse('a proxy refused a read');
  }
  if (typeof data === 'string') refuse(data);
  apply(mapSet, reads, [value, data]);
  return data;
}

/** @param {Reads} reads @param {unknown} value */
function record(reads, value) {
  const data = own(reads, value);
  return data === null || isArray(data) ? null : data;
}

/** @param {Reads} reads @param {unknown} value */
const wordsOf = (reads, value) => typeof value === 'string' ? value
  : own(reads, value) === null ? undefined : richText(value);

/** @param {unknown} value */
const visible = (value) => typeof value === 'string' && trimmed(value) ? value : '';

/** As cardWords: the first card words. @param {Reads} reads @param {any} b */
function firstCard(reads, b) {
  if (b.type !== 'cards') return undefined;
  const heading = firstText([b.heading, b.title]);
  if (heading) return heading;
  const list = b.items !== null && typeof b.items === 'object' && listKind(b.items) ? own(reads, b.items) : null;
  /** @type {unknown[]} */ const items = [];
  if (record(reads, b.slots)) put(items, 0, { __proto__: null, slots: b.slots });
  if (list) for (let i = 0; i < list.length; i++) put(items, items.length, list[i]);
  for (let i = 0; i < items.length; i++) {
    const item = record(reads, items[i]);
    if (!item) continue;
    const card = record(reads, item.slots) ?? { __proto__: null };
    const title = trimmed(richText(item.heading ?? item.title ?? card.title));
    if (hasText(title)) return title;
    // Promote just the first visible body row. Flattening the whole body repeats later paragraphs.
    const body = item.text ?? item.body ?? item.content ?? card.body;
    const rows = paneDetail({ title: '', block: { type: 'card', body } });
    if (rows.length) return rows[0];
    if (item.media || card.media || item.action || card.action) return typeName(b.type);
  }
}

/** A divider's pane draws a rule, never the word "Divider": a reader sees a break between parts, as on Web. */
export const DIVIDER_RULE = '─'.repeat(20);

/** @param {unknown} block @param {boolean} media */
export function blockTitle(block, media) {
  /** @type {Reads} */ const reads = new SavedMap();
  const b = record(reads, block);
  if (!b) refuse('a block is a record');
  if (b.type === 'divider') return DIVIDER_RULE;
  if (b.type === 'form') return formName(b);
  const card = firstCard(reads, b);
  if (card !== undefined) return card;
  if (b.type === 'figure' || b.type === 'image') {
    // As figureCaption; an object caption is no words.
    const source = b.caption ?? b.text, name = firstText([b.label, b.title, b.name]);
    const caption = source == null ? name && trimmed(name)
      : typeof source === 'object' || typeof source === 'function' ? '' : toText(source);
    return hasText(caption) ? caption : '';
  }
  // A list draws its items below the pane's label (tui-list.js), so only a name of its own titles it.
  if (listOf(b)) return trimmed(firstText([b.label, b.title, b.name]) ?? '');
  let paragraph;
  if (b.type === 'gallery' || b.type === 'code') {
    const name = firstText([b.title, b.label, b.heading, b.name, record(reads, b.slots)?.title]);
    if (name) return name;
    if (b.type === 'code') return firstText([b.caption]) ?? typeName(b.type);
    return firstText([b.text, b.content]) ?? typeName(b.type);
  }
  if (b.type === 'hero' || b.type === 'card') {
    const title = wordsOf(reads, b.heading ?? b.title ?? record(reads, b.slots)?.title);
    if (hasText(title)) return title;
  }
  if (b.type === 'paragraph' || b.type === 'rich-text' || b.type === 'text'
    || b.type === 'eyebrow' || b.type === 'pullquote') {
    paragraph = wordsOf(reads, typeof b.text === 'string' || own(reads, b.text) !== null ? b.text : b.content);
  }
  if (paragraph === '') return '';
  if (b.type === 'callout' || b.type === 'quote') {
    // As blockWords: a callout's title, then the body.
    const slots = b.type === 'callout' ? record(reads, b.slots) : null;
    const prose = firstText([b.type === 'callout' ? b.title : '', visible(wordsOf(reads, b.text))
      || visible(wordsOf(reads, b.content)) || (slots ? visible(slots.body) : '')]);
    if (prose) return prose;
    if (typeof b.text === 'string' || typeof b.content === 'string' || own(reads, b.content) !== null) return '';
  }

  const held = b.type === 'heading' ? b.heading ?? b.text ?? b.content : undefined;
  const heading = visible(wordsOf(reads, held)) || held;
  const actionLabel = b.type === 'link' || b.type === 'button' ? b.label : undefined;
  const child = media ? record(reads, b.child) : null, content = media ? record(reads, b.content) : null;
  const caption = media ? firstText([b.caption, child?.caption, content?.caption, b.text]) : undefined;
  const slotTitle = record(reads, b.slots)?.title;
  if (b.type === 'action') {
    const label = typeof b.text === 'string' ? b.text : b.label;
    return hasText(label) ? label : firstText([b.title, b.name, slotTitle, b.caption]) ?? typeName(b.type);
  }
  const displayText = typeof heading === 'string' ? heading : paragraph ?? b.text;
  if (typeof displayText === 'string' && !hasText(displayText)) {
    return firstText([caption, b.label, b.title, b.name, slotTitle]) ?? '';
  }
  // A block with no words is named by its type ('Paragraph'), never by its id.
  return firstText([heading, actionLabel, caption, displayText, media ? undefined : b.content, b.label, b.title,
    b.name, slotTitle, b.caption]) ?? typeName(b.type);
}

/** A tab as four spaces, a control as `\xNN`; two cells unless ASCII. @param {string} text */
function glyphOf(text) {
  let glyph = '', ascii = true;
  for (let i = 0; i < text.length; i++) {
    const code = apply(charCode, text, [i]);
    if (code === 9) glyph += '    ';
    else if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) glyph += '\\x' + HEX[code >> 4] + HEX[code & 15];
    else {
      glyph += text[i];
      ascii = ascii && code <= 0x7e;
    }
  }
  return { glyph, cells: ascii ? glyph.length : 2 };
}

/** @param {string} text */
const isBreak = (text) => text === '\n' || text === '\r' || text === '\r\n';

/** Whole grapheme clusters; two cells for non-ASCII ones, which may be wide.
 * @param {unknown} title @param {unknown} cols @returns {string[]} */
export function wrapTitle(title, cols) {
  if (typeof title !== 'string') refuse('a title is a string');
  if (typeof cols !== 'number') refuse('a width is a number');
  /** @type {string[]} */ const lines = [];
  let line = '', used = 0;
  const iterator = apply(segmentsOf, apply(segment, GRAPHEMES, [title]), []);
  for (let step = apply(nextSegment, iterator, []); !step.done; step = apply(nextSegment, iterator, [])) {
    const part = /** @type {string} */ (step.value.segment);
    const { glyph, cells } = isBreak(part) ? { glyph: '', cells: -1 } : glyphOf(part);
    if (cells < 0 || used + cells > cols) {
      put(lines, lines.length, line);
      line = '';
      used = 0;
    }
    line += glyph;
    used += cells < 0 ? 0 : cells;
  }
  put(lines, lines.length, line);
  return lines;
}
