// Shared readers for a callout's title and body and a quote's text and attribution. A block, its slots, its cards and
// rich words are read once each as own enumerable data (a list: one length, one key list, one read per item): no
// getter runs, no prototype supplies words, a hole is no card, and a hostile proxy reads as no block, never throwing.
// Every built-in is taken at load and called through the saved Reflect.apply, so replacing one later changes nothing.
import { isList, ownData } from './own-data.js';

/** @typedef {{ title: string, text: string, attribution: string }} BlockWords */

const apply = Reflect.apply, define = Reflect.defineProperty, execRegExp = RegExp.prototype.exec;
const slice = String.prototype.slice, trim = String.prototype.trim, construct = Reflect.construct;
const ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor, hasOwn = Object.hasOwn;
const isSafe = Number.isSafeInteger, SavedSet = Set;
const setHas = Set.prototype.has, setAdd = Set.prototype.add, setDelete = Set.prototype.delete;
const VISIBLE = /[^\s\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}\p{Mark}\u2800]/u;
// One UTF-16 unit each: every Bidi_Control, \s and Cc unit is in the BMP, so a unit test is a code point test.
const BIDI = /^\p{Bidi_Control}$/u, CONTROL = /^\p{Cc}$/u, GAP = /^[\s\p{Cc}]$/u;

/** @param {RegExp} pattern @param {string} text */
const found = (pattern, text) => apply(execRegExp, pattern, [text]) !== null;

/** A data field with no prototype, so no setter or planted `get` on a prototype intercepts it.
 * @param {unknown} value @returns {PropertyDescriptor} */
const entry = (value) => /** @type {PropertyDescriptor} */ (
  { __proto__: null, value, writable: true, enumerable: true, configurable: true });

/** @param {string} text */
const trimmed = (text) => apply(trim, text, []);

/** @param {unknown[]} list @param {unknown} value */
const append = (list, value) => apply(define, undefined, [list, list.length, entry(value)]);

/** A list's own items in index order, null for no list: its `length` (a safe integer to 2^32 - 1, else no items)
 * and keys read once, each index below the length once; a hole, accessor or prototype gives none.
 * @param {unknown} value @returns {unknown[] | null} */
function listItems(value) {
  if (!isList(value)) return null;
  /** @type {unknown[]} */ const out = [];
  /** @type {number[]} */ const at = [];
  try {
    const size = apply(describe, undefined, [value, 'length']);
    const length = size !== undefined && apply(hasOwn, undefined, [size, 'value']) ? size.value : -1;
    if (!apply(isSafe, undefined, [length]) || length < 0 || length > 0xffffffff) return out;
    const keys = apply(ownKeys, undefined, [value]);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], index = typeof key === 'string' ? +key : -1;
      if (!apply(isSafe, undefined, [index]) || index < 0 || index >= length || `${index}` !== key) continue;
      let to = at.length;
      for (; to > 0 && at[to - 1] > index; to--) apply(define, undefined, [at, to, entry(at[to - 1])]);
      apply(define, undefined, [at, to, entry(index)]);
    }
  } catch {
    return out;
  }
  for (let i = 0; i < at.length; i++) {
    try {
      const e = apply(describe, undefined, [value, `${at[i]}`]);
      if (e !== undefined && e.enumerable === true && apply(hasOwn, undefined, [e, 'value'])) append(out, e.value);
    } catch { /* a trap that throws gives no item */ }
  }
  return out;
}

// Walk entry kinds: a value, a list whose items are blocks (a space follows each), and the end of a node's subtree.
const NODE = 0, BLOCKS = 1, LEAVE = 2;

/** Rich words as rich-text.js reads them: a string, runs, blocks of runs or text nodes. @param {unknown} value */
function plainWords(value) {
  /** @type {[unknown, number][]} */ const stack = [];
  let top = 0, words = '';
  const push = (/** @type {unknown} */ node, /** @type {number} */ kind) => {
    apply(define, undefined, [stack, top, entry([node, kind])]);
    top++;
  };
  const seen = construct(SavedSet, []);
  push(value, NODE);
  while (top > 0) {
    top--;
    const node = stack[top][0], kind = stack[top][1];
    if (typeof node === 'string') words += node;
    else if (kind === LEAVE) apply(setDelete, seen, [node]);
    else if (node !== null && typeof node === 'object' && !apply(setHas, seen, [node])) {
      apply(setAdd, seen, [node]);
      push(node, LEAVE);
      const items = listItems(node);
      if (items) {
        for (let i = items.length - 1; i >= 0; i--) {
          if (kind === BLOCKS) push(' ', NODE);
          push(items[i], NODE);
        }
        continue;
      }
      const d = ownData(node);
      if (!d) continue;
      if (isList(d.blocks)) push(d.blocks, BLOCKS);
      else {
        push(d.heading ?? d.text ?? d.content ?? d.inline ?? d.runs ?? d.children
          ?? (d.type === 'text' && typeof d.value === 'string' ? d.value : undefined), NODE);
      }
    }
  }
  return words;
}

/** The value's own data when it is a record, an object that is no list; else, or when a trap makes it unreadable,
 * null. @param {unknown} value @returns {Record<string, unknown> | null} */
const recordOf = (value) => value !== null && typeof value === 'object' && !isList(value) ? ownData(value) : null;

/** Whether a string contains visible text. @param {unknown} value @returns {value is string} */
export function hasText(value) {
  return typeof value === 'string' && found(VISIBLE, value);
}

/** Clean plain editable words, keeping paragraph breaks when requested. @param {unknown} value */
export function cleanWords(value, multiline = false) {
  if (!hasText(value)) return '';
  let text = '';
  for (let i = 0; i < value.length; i++) {
    const unit = apply(slice, value, [i, i + 1]);
    if (!found(BIDI, unit)) text += unit;
  }
  let out = '', gap = false;
  for (let i = 0; i < text.length; i++) {
    let unit = apply(slice, text, [i, i + 1]);
    if (multiline && unit === '\r') {
      if (apply(slice, text, [i + 1, i + 2]) === '\n') i++;
      unit = '\n';
    }
    if (multiline ? unit !== '\n' && found(CONTROL, unit) : found(GAP, unit)) {
      if (!gap) out += ' ';
      gap = true;
    } else {
      out += unit;
      gap = false;
    }
  }
  return trimmed(out);
}

const words = (/** @type {unknown} */ value) => typeof value === 'string' && trimmed(value) ? value : '';

/** A callout's title, '' unless it is a string with visible words: one rule for Web, Email and Terminal.
 * @param {unknown} value */
export const titleWords = (value) => hasText(value) ? value : '';

/** A metric: a callout whose `tone` is 'metric', its title a figure drawn large over its body, a short label.
 * @param {unknown} block */
export const isMetric = (block) => {
  const b = recordOf(block);
  return b !== null && b.type === 'callout' && b.tone === 'metric';
};

/** Hero styling is local to the block.
 * @param {unknown} block */
export const isLead = (block) => {
  const b = recordOf(block);
  return b !== null && b.tone === 'lead' &&
    (b.type === 'heading' || b.type === 'paragraph' || b.type === 'rich-text' || b.type === 'action');
};

/**
 * A callout's or a quote's words, each '' when the block has none; null for any other block. A callout's body is plain
 * words from its `text`, else from its `content`, else its `slots.body`. A quote has the same order without the slot.
 * Pass the block as the surface shows it (`displayBlock`), so a bound body reads as its placeholder.
 * @param {unknown} block @returns {BlockWords | null}
 */
export function blockWords(block) {
  const b = recordOf(block);
  if (!b || (b.type !== 'callout' && b.type !== 'quote')) return null;
  const callout = b.type === 'callout';
  return {
    title: callout ? titleWords(b.title) : '',
    text: readBody(b).text,
    attribution: callout ? '' : words(b.attribution),
  };
}

/**
 * Where `blockWords` reads a callout's or a quote's body from, so an edit writes back to the same place: `text`,
 * else `content`, else a callout's `slots.body`, whichever first has words; `text` when none has.
 * @param {unknown} block @returns {'text' | 'content' | 'slots.body'}
 */
export function bodyKey(block) {
  return readBody(recordOf(block) ?? ownData(0)).key;
}

/** @param {Record<string, unknown>} b @returns {{ key: 'text' | 'content' | 'slots.body', text: string }} */
function readBody(b) {
  const text = words(readWords(b.text));
  if (text) return { key: 'text', text };
  const content = words(readWords(b.content));
  if (content) return { key: 'content', text: content };
  const slots = b.type === 'callout' ? recordOf(b.slots) : null;
  const slot = slots ? words(slots.body) : '';
  return slot ? { key: 'slots.body', text: slot } : { key: 'text', text: '' };
}

/** @param {unknown} value */
const structuredText = (value) => value !== null && typeof value === 'object';

/** Whether the displayed callout or quote body uses rich content. @param {unknown} block */
export function isRichBody(block) {
  const b = recordOf(block);
  if (!b || (b.type !== 'callout' && b.type !== 'quote')) return false;
  const key = readBody(b).key;
  return key !== 'slots.body' && structuredText(b[key]);
}

/** A supplied text string or rich content, even when empty. @param {unknown} value */
export const hasWordSource = (value) => typeof value === 'string' || structuredText(value);

/** @param {unknown} value */
function readWords(value) {
  if (typeof value === 'string') return value;
  if (structuredText(value)) return plainWords(value);
}

/** @param {unknown} block */
function paragraphSource(block) {
  const b = recordOf(block);
  if (!b || (b.type !== 'paragraph' && b.type !== 'rich-text')) return undefined;
  const text = b.text;
  return hasWordSource(text) ? text : hasWordSource(b.content) ? b.content : undefined;
}

/** Whether the displayed paragraph uses rich content. @param {unknown} block */
export function isRichParagraph(block) {
  return structuredText(paragraphSource(block));
}

/** The words a paragraph draws, preserving an explicitly empty string. @param {unknown} block */
export function paragraphWords(block) {
  return readWords(paragraphSource(block));
}

/** A heading's words, a list's too, with the fallbacks earlier drafts used. @param {unknown} block */
export function headingWords(block) {
  const b = recordOf(block) ?? ownData(0);
  const held = b.heading ?? b.text ?? b.content;
  return readWords(held) ?? held;
}

/** An Action's words, sharing the inspector's legacy text slot. @param {unknown} block */
export function actionWords(block) {
  const b = recordOf(block) ?? ownData(0);
  return typeof b.text === 'string' ? b.text : b.label;
}

/** Authored titles and bodies in a card collection, in reading order. @param {unknown} block */
export function cardWords(block) {
  const b = recordOf(block);
  /** @type {string[]} */ const out = [];
  if (!b || b.type !== 'cards') return out;
  const lead = recordOf(b.slots), items = listItems(b.items) ?? [];
  for (let i = lead ? -1 : 0; i < items.length; i++) {
    const item = i < 0 ? ownData(0) : recordOf(items[i]);
    if (!item) continue;
    const card = (i < 0 ? lead : recordOf(item.slots)) ?? ownData(0);
    const pair = [item.title ?? card.title, item.text ?? item.body ?? item.content ?? card.body];
    for (let j = 0; j < 2; j++) {
      const text = trimmed(plainWords(pair[j]));
      if (hasText(text)) append(out, text);
    }
  }
  return out;
}

/** The figure caption shared by Web and Terminal: a caption that is an object or a symbol is no words.
 * @param {unknown} block */
export function figureCaption(block) {
  const b = recordOf(block) ?? ownData(0);
  const caption = b.caption ?? b.text;
  if (caption != null) return typeof caption === 'string' ? caption
    : typeof caption === 'number' || typeof caption === 'boolean' || typeof caption === 'bigint' ? `${caption}` : '';
  const names = [b.label, b.title, b.name];
  for (let i = 0; i < 3; i++) if (hasText(names[i])) return trimmed(/** @type {string} */ (names[i]));
  return undefined;
}

/** How a quote's attribution reads below its text, on Web and Terminal alike. @param {string} name */
export const attributionLine = (name) => `— ${name}`;
