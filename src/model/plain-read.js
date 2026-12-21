// Reads a stored block's words as plain lines of runs (plain-words.js says which words each type has). Everything is
// read as own data only, so no getter runs and a hostile proxy has no words. One call reads at most MAX_STEPS values,
// MAX_DEPTH levels and MAX_CHARS characters; `cut` says that something was left out. Built-ins are taken at load and
// lists are walked by index and written by definition, so a page that replaces one later changes no words.
import { cleanWords } from './block-words.js';
import { isList, ownData, ownList } from './own-data.js';
import { safeActionUrl } from './page-url.js';

/** @typedef {{ text: string, href?: string, italic?: boolean }} Run */
/** @typedef {Record<string, any>} Data */
/** `lossy`: something other than words was left out, such as a picture or a chart.
 * @typedef {{ lines: Run[][], lossy: boolean, cut: boolean, steps: number, chars: number }} Out */
/** @typedef {(d: Data, w: Walk) => void} Read */
/** A list of names as a table with no prototype. @typedef {Readonly<Record<string, true>>} Names */
/** `prose`: the types that are all words. `other`: reads a type nobody told us about.
 * @typedef {{ read: Readonly<Record<string, Read>>, prose: Names, other: Read }} Types */

const call = Reflect.apply, define = Reflect.defineProperty, finite = Number.isFinite;
const exec = RegExp.prototype.exec, trimText = String.prototype.trim, sliceText = String.prototype.slice;
const trimStart = String.prototype.trimStart, trimEnd = String.prototype.trimEnd;
const MAX_DEPTH = 48, MAX_STEPS = 20000, MAX_CHARS = 100000;
const EDGE = /^\s/, END = /\s$/, HIGH = /[\ud800-\udbff]$/, SLASH = /\/$/;
const WEB = /^https?:\/\//i;

/** @template T @param {T[]} list @param {T} value */
export const push = (list, value) => {
  call(define, undefined, [list, list.length,
    { __proto__: null, value, writable: true, enumerable: true, configurable: true }]);
};
/** @template T @param {T[]} list @param {readonly T[]} more */
const pushAll = (list, more) => { for (let i = 0; i < more.length; i++) push(list, more[i]); };
/** @param {readonly string[]} list @returns {Names} */
export function names(list) {
  /** @type {Record<string, true>} */ const table = Object.create(null);
  for (const name of list) table[name] = true;
  return Object.freeze(table);
}
/** @param {Names} table @param {unknown} name */
export const listed = (table, name) => typeof name === 'string' && table[name] === true;
/** @param {RegExp} pattern @param {string} text */
export const matches = (pattern, text) => call(exec, pattern, [text]) !== null;
/** @param {string} text @returns {string} */
export const trimmed = (text) => call(trimText, text, []);
/** @param {string} text @param {number} from @param {number} [to] @returns {string} */
export const cut = (text, from, to) => call(sliceText, text, [from, to]);
/** The text's rows. @param {string} text */
export function rowsOf(text) {
  /** @type {string[]} */ const rows = [];
  let from = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i < text.length && text[i] !== '\n') continue;
    push(rows, cut(text, from, i));
    from = i + 1;
  }
  return rows;
}
/** The parts that say something, joined. @param {readonly string[]} parts @param {string} gap */
export function joined(parts, gap) {
  let out = '';
  for (let i = 0; i < parts.length; i++) if (parts[i]) out += (out ? gap : '') + parts[i];
  return out;
}

const BREAKS = names(['br', 'break', 'hardBreak', 'hard-break']);
const INLINE = names(['br', 'break', 'hardBreak', 'hard-break', 'text', 'link', 'bold', 'italic', 'strong', 'em',
  'emphasis', 'underline', 'strike', 'strikethrough', 'highlight', 'mark', 'sub', 'sup', 'mention']);
/** A run or a mark inside a line, never a block of its own. @param {unknown} type */
export const isInline = (type) => listed(INLINE, type);
/** @param {unknown} value @returns {Data | null} */
export const recordOf = (value) => value !== null && typeof value === 'object' && !isList(value) ? ownData(value)
  : null;
/** @param {unknown} value @returns {any[]} */
export const listItems = (value) => ownList(value).items;
/** A web address a reader can open. @param {unknown} value @returns {value is string} */
export const isWeb = (value) => typeof value === 'string' && matches(WEB, value);

/** @returns {Out} */
export const newOut = () => ({ lines: [], lossy: false, cut: false, steps: MAX_STEPS, chars: MAX_CHARS });

/** Spends one read. @param {Out} out @param {number} depth */
function spend(out, depth) {
  if (depth <= MAX_DEPTH && out.steps-- > 0) return true;
  out.cut = true;
  return false;
}

/** One stored string as a run: controls folded, line breaks and the space at either end kept. @param {Run[]} to
 * @param {string} raw @param {Out} out @param {string} [href] */
function addRun(to, raw, out, href) {
  let text = raw;
  if (text.length > out.chars) {
    out.cut = true;
    text = cut(text, 0, out.chars);
    if (matches(HIGH, text)) text = cut(text, 0, text.length - 1);
  }
  out.chars -= text.length;
  const words = cleanWords(text, !href), opens = matches(EDGE, text);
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
  if (isList(value)) {
    const items = listItems(value);
    for (let i = 0; i < items.length; i++) addRuns(to, items[i], out, depth + 1, href);
    return;
  }
  const d = recordOf(value);
  if (!d) return;
  if (listed(BREAKS, d.type)) return push(to, { text: '\n' });
  const binding = recordOf(d.binding);
  if (binding) return addRuns(to, binding.fallback, out, depth + 1, href);
  if (isList(d.blocks)) {
    const items = listItems(d.blocks);
    for (let i = 0; i < items.length; i++) {
      if (i) push(to, { text: '\n' });
      addRuns(to, items[i], out, depth + 1, href);
    }
    return;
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

/** Adds one line, trimmed; a line with nothing to see is none. @param {Out} out @param {Run[]} line */
function add(out, line) {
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

/** A walk through one block. `line`, `join` and `link` say words; `block`, `many` and `each` read its parts. */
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
  join(parts, gap) { add(this.out, [{ text: this.text(parts, gap) }]); }

  /** @param {string} text @param {unknown} address @param {string} [before] */
  link(text, address, before = '') {
    const href = safeActionUrl(address);
    if (text) add(this.out, [{ text: before }, href ? { text, href } : { text }]);
  }

  /** Each record of a list; anything else in it is a line. @param {unknown} list @param {Read} read */
  each(list, read) {
    const items = listItems(list);
    for (let i = 0; i < items.length; i++) {
      const d = recordOf(items[i]);
      if (d && !isInline(d.type)) read(d, this);
      else this.line(items[i]);
    }
  }

  /** One block, a list of blocks, or the words of one line. @param {unknown} value */
  many(value) {
    if (!isList(value)) return sitsInLine(value) ? this.line(value) : this.block(value);
    const items = listItems(value);
    let lists = false, inline = true;
    for (let i = 0; i < items.length; i++) {
      lists ||= isList(items[i]);
      inline &&= sitsInLine(items[i]);
    }
    if (inline && !lists) return this.line(items);
    for (let i = 0; i < items.length; i++) lists ? this.many(items[i]) : this.block(items[i]);
  }

  /** @param {unknown} value @returns {void} */
  block(value) {
    const d = recordOf(value);
    if (!d) return this.line(value);
    if (!spend(this.out, this.depth)) return;
    const { read, prose, other } = this.types, binding = recordOf(d.binding);
    const inner = new Walk(this.types, this.out, this.depth + 1);
    if (this.depth && typeof d.type === 'string' && !listed(prose, d.type)) this.out.lossy = true;
    if (binding) inner.line(d.text ?? binding.fallback);
    else (typeof d.type === 'string' && read[d.type] || other)(d, inner);
  }

  /** A source a reader can open; an internal reference is left out. @param {unknown} source */
  source(source) {
    if (!isWeb(source) || !safeActionUrl(source)) return;
    const bare = cut(source, source[4] === ':' ? 7 : 8);
    this.link(matches(SLASH, bare) ? cut(bare, 0, bare.length - 1) : bare, source, 'Source: ');
  }
}
