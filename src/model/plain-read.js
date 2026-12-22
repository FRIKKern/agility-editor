// Reads a stored block's words as plain lines of runs (plain-words.js says which words each type has). Everything is
// read as own data only, so no getter runs and a hostile proxy has no words. One call reads at most MAX_STEPS values,
// MAX_DEPTH levels and MAX_CHARS characters, one list item at a time, and stops there; `cut` says that something was
// left out. Built-ins are taken at load, and lists are walked by index and written by definition.
import { cleanWords, hasText } from './block-words.js';
import { isInternal } from './internal-text.js';
import { isList } from './own-data.js';
import { safeActionUrl } from './page-url.js';
import { cut, cutLetters, isInline, isWeb, itemAt, joined, listed, listItems, matches, names, push, recordOf, rowsOf,
  sizeOf, trimmed } from './plain-tools.js';

/** @typedef {{ text: string, href?: string, italic?: boolean }} Run */
/** @typedef {Record<string, any>} Data */
/** `lossy`: something other than words was left out, such as a picture or a chart.
 * `strict`: inside a type nobody told us about, where a text may be no words (internal-text.js).
 * @typedef {{ lines: Run[][], lossy: boolean, cut: boolean, steps: number, chars: number, strict: boolean }} Out */
/** @typedef {(d: Data, w: Walk) => void} Read */
/** @typedef {import('./plain-tools.js').Names} Names */
/** `prose`: the types that are all words. `other`: reads a type nobody told us about. `filled`: a block with the
 * words its field gives it. @typedef {{ read: Readonly<Record<string, Read>>, prose: Names, other: Read,
 *   filled: (d: Data, words: unknown) => Data }} Types */

const call = Reflect.apply, finite = Number.isFinite;
const trimStart = String.prototype.trimStart, trimEnd = String.prototype.trimEnd;
const MAX_DEPTH = 48, MAX_STEPS = 20000, MAX_CHARS = 100000;
const EDGE = /^\s/, END = /\s$/, SLASH = /\/$/, UNSHOWN = /[\s\p{Cc}\p{Cf}]/u;
// What cleanWords would change, besides the space at either end: controls but a line break, and direction marks.
const DIRTY = /[\0-\x09\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/, GAPS = /[^\S ]|\s\s/;

/** @template T @param {T[]} list @param {readonly T[]} more */
const pushAll = (list, more) => { for (let i = 0; i < more.length; i++) push(list, more[i]); };
const BREAKS = names(['br', 'break', 'hardBreak', 'hard-break']);

/** A fresh reading, with a smaller budget for a block's name. @param {boolean} [short] @returns {Out} */
export const newOut = (short = false) => ({ lines: [], lossy: false, cut: false, strict: false,
  steps: short ? 400 : MAX_STEPS, chars: short ? 2000 : MAX_CHARS });

/** Spends one read. @param {Out} out @param {number} depth */
function spend(out, depth) {
  if (depth <= MAX_DEPTH && out.chars > 0 && out.steps-- > 0) return true;
  out.cut = true;
  return false;
}

/** Reads a list one item at a time until it or the budget ends. @param {Out} out @param {unknown} list
 * @param {(item: any, i: number) => void} read */
export function readItems(out, list, read) {
  const size = sizeOf(list);
  for (let i = 0; i < size; i++) {
    if (!spend(out, 0)) return;
    read(itemAt(list, i), i);
  }
}

/** The text up to what is left of the budget, before anything reads through it. @param {string} text
 * @param {Out} out */
function within(text, out) {
  if (text.length <= out.chars) return text;
  out.cut = true;
  return cutLetters(text, out.chars);
}

/** One stored string as a run: controls folded, line breaks and the space at either end kept. @param {Run[]} to
 * @param {string} raw @param {Out} out @param {string} [href] */
function addRun(to, raw, out, href) {
  const text = within(raw, out);
  out.chars -= text.length;
  const dirty = matches(DIRTY, text) || (!!href && matches(GAPS, text)), opens = matches(EDGE, text);
  const words = dirty ? cleanWords(text, !href) : hasText(text) ? trimmed(text) : '';
  if (!words) return opens ? push(to, { text: ' ' }) : undefined;
  const whole = (opens ? ' ' : '') + words + (matches(END, text) ? ' ' : '');
  push(to, href ? { text: whole, href } : { text: whole });
}

/** Adds the runs of an inline value: a string, a number, runs, links and text nodes. @param {Run[]} to
 * @param {unknown} value @param {Out} out @param {number} depth @param {string} [href] @returns {void} */
function addRuns(to, value, out, depth, href) {
  if (value == null || typeof value === 'boolean' || !spend(out, depth)) return;
  if (typeof value === 'string') return addRun(to, value, out, href);
  if (typeof value === 'number') return finite(value) ? addRun(to, `${value}`, out, href) : undefined;
  if (isList(value)) return readItems(out, value, (item) => addRuns(to, item, out, depth + 1, href));
  const d = recordOf(value);
  if (!d) return;
  if (listed(BREAKS, d.type)) return push(to, { text: '\n' });
  const binding = recordOf(d.binding);
  if (binding) return addRuns(to, binding.fallback, out, depth + 1, href);
  if (isList(d.blocks)) {
    return readItems(out, d.blocks, (item, i) => {
      if (i) push(to, { text: '\n' });
      addRuns(to, item, out, depth + 1, href);
    });
  }
  const marks = listItems(d.marks);
  let link = href || (d.type === 'link' ? safeActionUrl(d.href) : '');
  for (let i = 0; !link && i < marks.length; i++) {
    const mark = recordOf(marks[i]);
    if (mark?.type === 'link') link = safeActionUrl(mark.href);
  }
  addRuns(to, d.text ?? d.value ?? d.content ?? d.children ?? d.inline ?? d.runs ?? d.label, out, depth + 1,
    link || undefined);
}

/** The line without what is no words, when its block may hold such: all of it, or a run beside other words.
 * @param {Out} out @param {Run[]} line */
function wordsOnly(out, line) {
  /** @type {Run[]} */ const kept = [];
  let whole = '';
  for (let i = 0; i < line.length; i++) whole += line[i].text;
  const none = isInternal(whole);
  for (let i = 0; !none && i < line.length; i++) {
    const { text, href } = line[i], last = i === line.length - 1;
    // A run that is only part of a word, as "/or" after "and", is judged with the rest of the line alone.
    const alone = (i === 0 || matches(EDGE, text) || matches(END, line[i - 1].text))
      && (last || matches(END, text) || matches(EDGE, line[i + 1].text));
    if (href || !alone || !isInternal(text)) push(kept, line[i]);
  }
  if (kept.length < line.length) out.lossy = true;
  return kept;
}

/** Adds one line, trimmed; a line with nothing to see is none. @param {Out} out @param {Run[]} all */
function add(out, all) {
  const line = out.strict ? wordsOnly(out, all) : all;
  let from = 0, to = line.length - 1;
  while (from <= to && !trimmed(line[from].text)) from++;
  while (to >= from && !trimmed(line[to].text)) to--;
  if (from > to) return;
  /** @type {Run[]} */ const kept = [];
  for (let i = from; i <= to; i++) {
    let text = line[i].text;
    if (i === from) text = call(trimStart, text, []);
    if (i === to) text = call(trimEnd, text, []);
    push(kept, { ...line[i], text });
  }
  push(out.lines, kept);
}

/** Whether a list item sits inside a line. @param {unknown} item */
function sitsInLine(item) {
  const d = recordOf(item);
  return !d || isInline(d.type) || (d.type === undefined && !d.label && !d.title
    && (typeof d.text === 'string' || typeof d.value === 'string'));
}

/** A walk through one block: `line`, `join` and `link` say words; `block`, `many` and `each` read its parts. */
export class Walk {
  /** @param {Types} types @param {Out} out @param {number} [depth] */
  constructor(types, out, depth = 0) {
    this.types = types;
    this.out = out;
    this.depth = depth;
  }

  /** One line of inline values, `before` first. @param {unknown} value @param {string} [before] */
  line(value, before = '') {
    /** @type {Run[]} */ const line = [];
    addRuns(line, value, this.out, this.depth);
    if (!before) return add(this.out, line);
    /** @type {Run[]} */ const whole = [{ text: before }];
    pushAll(whole, line);
    for (let i = 0; i < line.length; i++) if (trimmed(line[i].text)) return add(this.out, whole);
  }

  /** Inline words as a string on one row. @param {unknown} value */
  words(value) {
    /** @type {Run[]} */ const line = [];
    addRuns(line, value, this.out, this.depth);
    let text = '';
    for (let i = 0; i < line.length; i++) text += line[i].text;
    const rows = rowsOf(text);
    for (let i = 0; i < rows.length; i++) rows[i] = trimmed(rows[i]);
    return joined(rows, ' ');
  }

  /** Each value's words, joined. @param {readonly unknown[]} parts @param {string} gap */
  text(parts, gap) {
    /** @type {string[]} */ const said = [];
    for (let i = 0; i < parts.length; i++) push(said, this.words(parts[i]));
    return joined(said, gap);
  }

  /** The same as one line. @param {readonly unknown[]} parts @param {string} gap */
  join(parts, gap) { this.say(this.text(parts, gap)); }

  /** One line already read. @param {string} text */
  say(text) { add(this.out, [{ text }]); }

  /** A stored text as far as the budget reaches. @param {unknown} text */
  within(text) { return typeof text === 'string' ? within(text, this.out) : ''; }

  /** @param {string} text @param {unknown} address @param {string} [before] */
  link(text, address, before = '') {
    const href = safeActionUrl(address);
    if (text) add(this.out, [{ text: before }, href ? { text, href } : { text }]);
  }

  /** Each record of a list; anything else in it is a line. @param {unknown} list @param {Read} read */
  each(list, read) {
    readItems(this.out, list, (item) => {
      const d = recordOf(item);
      if (d && !isInline(d.type)) read(d, this);
      else this.line(item);
    });
  }

  /** One block, a list of blocks, or the words of one line. @param {unknown} value */
  many(value) {
    if (!isList(value)) return sitsInLine(value) ? this.line(value) : this.block(value);
    let lists = false, inline = true;
    // Asked of the first items only.
    for (let i = 0; i < sizeOf(value) && i < 200; i++) {
      lists ||= isList(itemAt(value, i));
      inline &&= sitsInLine(itemAt(value, i));
    }
    if (inline && !lists) return this.line(value);
    readItems(this.out, value, (item) => lists ? this.many(item) : this.block(item));
  }

  /** The same for a type nobody told us about, where a list of plain texts is a list, not one line in pieces.
   * @param {unknown} value */
  loose(value) {
    let texts = sizeOf(value) > 1;
    for (let i = 0; texts && i < sizeOf(value) && i < 200; i++) {
      const item = itemAt(value, i);
      texts = typeof item === 'string' || typeof item === 'number';
    }
    if (texts) readItems(this.out, value, (item) => this.line(item));
    else this.many(value);
  }

  /** @param {unknown} value @returns {void} */
  block(value) {
    const d = recordOf(value);
    if (!d) return this.line(value);
    if (!spend(this.out, this.depth)) return;
    const { read, prose, other, filled } = this.types, binding = recordOf(d.binding), { strict } = this.out;
    const inner = new Walk(this.types, this.out, this.depth + 1), typed = typeof d.type === 'string';
    if (this.depth && typed && !listed(prose, d.type)) this.out.lossy = true;
    // The outer block comes with its field's value in place (displayBlock), a nested one too when there is one
    // (live-parts.js). What is stored under a field that has no value is never shown, only its fallback.
    const words = !binding ? undefined : this.depth ? binding.fallback : d.content ?? d.text;
    if (!binding || words != null) {
      const own = binding ? filled(d, words) : d, reader = typed && read[own.type] || other;
      if (typed) this.out.strict = reader === other;
      reader(own, inner);
      this.out.strict = strict;
    }
  }

  /** A source a reader can open; an internal reference is left out. @param {unknown} source */
  source(source) {
    const text = this.words(source);
    // Read like any other text. Cut short, or with a character a reader can't see, it is no address to open.
    if (typeof source !== 'string' || text !== trimmed(source) || !isWeb(text) || matches(UNSHOWN, text)) return;
    const bare = cut(text, text[4] === ':' ? 7 : 8);
    this.link(matches(SLASH, bare) ? cut(bare, 0, bare.length - 1) : bare, text, 'Source: ');
  }
}
