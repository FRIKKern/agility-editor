// A block as a surface can show it. A type the surface draws itself comes back untouched. Any other type, one this
// editor has never heard of included, becomes a paragraph of its words in reading order (plain-words.js), so no stored
// block is ever blank without a word. When more than words was there (a chart's shape, a film, a picture), one short
// line in italics after the words says so. On Web a container keeps its blocks as blocks. The stored block is only
// read: a save writes it back as it was. Built-ins are taken at load, as in plain-read.js.
import { typeName } from './block-type-name.js';
import { isList } from './own-data.js';
import { paragraphRuns } from './paragraph-runs.js';
import { isInline, listed, listItems, matches, names, push, recordOf, rowsOf, trimmed } from './plain-read.js';
import { isKnown, isProse, plainLines } from './plain-words.js';

/** @typedef {import('./types.js').Block} Block */
/** @typedef {import('./plain-read.js').Run} Run */
/** @typedef {import('./plain-read.js').Data} Data */

const keysOf = Object.keys, call = Reflect.apply;
const TEXT = ['action', 'button', 'callout', 'cards', 'divider', 'field-bound', 'figure', 'form', 'heading', 'hero',
  'image', 'link', 'list', 'paragraph', 'quote', 'rich-text', 'text'];
/** The types Email and Terminal draw themselves. */
const READER = names([...TEXT, 'body']);
/** The types Web draws itself. */
const WEB = names([...TEXT, 'card', 'code', 'columns', 'custom', 'embed', 'expandable', 'eyebrow', 'gallery', 'media',
  'pullquote', 'steps', 'table', 'tabs', 'toc']);
/** The types whose content has fields in the editor. A divider has nothing to edit. */
const EDITED = names(['action', 'callout', 'divider', 'figure', 'form', 'heading', 'image', 'list', 'paragraph',
  'quote']);
/** How deep Web nests blocks (canvas/catalog-tree.js), the outer block counted. */
const WEB_LEVELS = 6;
const OPENS = /^(?:https?:\/\/|mailto:|tel:)/i;
const CUT = 'The rest is too long to show here.';
const WORD_KEYS = ['title', 'heading', 'text', 'content', 'body', 'label', 'attribution', 'caption'];

/** @param {unknown} value */
const filled = (value) => typeof value === 'string' && trimmed(value) !== '';
/** The block's own id, when it has one, for the block made from it. @param {Data} d @returns {Data} */
const sameId = (d) => d.id === undefined ? {} : { id: d.id };

/** A figure around words, as PortableDoc allows: no picture, and a child that is not one. @param {Data} d */
function holdsWords(d) {
  const child = d.type === 'figure' && !d.binding ? recordOf(d.child) : null;
  return !!child && !filled(d.src) && !filled(child.src) && !filled(recordOf(d.content)?.src ?? d.content)
    && typeof child.type === 'string' && child.type !== 'image' && child.type !== 'figure';
}

/** The blocks after a callout's first paragraph, as PortableDoc keeps them, which no surface draws. @param {Data} d */
const laterBlocks = (d) => d.type === 'callout' ? listItems(recordOf(d.slots)?.body) : [];

/** Whether the table's surface draws all of the block's words. @param {Readonly<Record<string, true>>} table
 * @param {Data} d */
const draws = (table, d) => listed(table, d.type) && !holdsWords(d) && !laterBlocks(d).length;

/** Whether a figure's child is words, so nothing is missing from it. @param {unknown} block */
export const figureOfWords = (block) => holdsWords(recordOf(block) ?? {});

/** Whether the block's content cannot be edited here. @param {unknown} block */
export function isReadOnlyType(block) {
  const d = recordOf(block);
  return !!d && filled(d.type) && (!listed(EDITED, d.type) || holdsWords(d));
}

/** The runs' text. @param {readonly Run[]} runs */
function textOf(runs) {
  let text = '';
  for (let i = 0; i < runs.length; i++) text += runs[i].text;
  return text;
}

/** Lines as runs with a break between them. Plain neighbours are one run, so a long block stays a small paragraph.
 * @param {readonly Run[][]} lines */
function broken(lines) {
  /** @type {Run[]} */ const runs = [];
  let plain = '';
  const flush = () => { if (plain) push(runs, { text: plain }); plain = ''; };
  for (let i = 0; i < lines.length; i++) {
    if (i) plain += '\n';
    for (let j = 0; j < lines[i].length; j++) {
      const run = lines[i][j];
      if (run.href || run.italic) { flush(); push(runs, run); } else plain += run.text;
    }
  }
  flush();
  return runs;
}

/** Runs as the one rich paragraph every surface reads. @param {readonly Run[]} runs @param {boolean} anyLink */
function richText(runs, anyLink) {
  /** @type {object[]} */ const content = [];
  for (let i = 0; i < runs.length; i++) {
    const { text, href, italic } = runs[i];
    /** @type {object[]} */ const marks = [];
    if (italic) push(marks, { type: 'italic' });
    if (href && (anyLink || matches(OPENS, href))) push(marks, { type: 'link', href });
    push(content, { type: 'text', text, marks });
  }
  return { blocks: [{ type: 'paragraph', content }] };
}

/** The line a reader gets after the words, or '' when the words are all there is. A type nobody named here has no
 * name a reader would know. @param {Data} d @param {ReturnType<typeof plainLines>} read */
function noteOf(d, { lines, lossy }) {
  if (isProse(d.type) && !lossy) return '';
  const name = isKnown(d.type) ? typeName(d.type) : '';
  if (lines.length) return name ? `${name}, shown as text only.` : 'Shown as text only.';
  return name ? `${name}: can’t be shown here.` : 'This part of the page can’t be shown here.';
}

/** The block as one paragraph. Its mail intent stays, and a binding that fills words. Email says "Uses plain text" to
 * the author of a type Web draws, or of a film. @param {Data} d @param {boolean} web @param {boolean} [short] */
function asParagraph(d, web, short = false) {
  const read = plainLines(d), note = noteOf(d, read), binding = recordOf(d.binding), intent = recordOf(d.intent);
  /** @type {Data} */ const out = { ...sameId(d), type: 'paragraph' };
  if (d.intent !== undefined) out.intent = d.intent;
  const differs = !web && (draws(WEB, d) || d.type === 'video');
  if (differs && (d.intent === undefined || (intent && intent.fallbackKind === undefined)))
    out.intent = { ...intent, fallbackKind: 'plain-text' };
  const mode = binding?.mode;
  if (binding && (mode === undefined || mode === 'text' || mode === 'rich')) out.binding = d.binding;
  if (read.cut || short) push(read.lines, [{ text: CUT, italic: true }]);
  if (note) push(read.lines, [{ text: note, italic: true }]);
  const runs = broken(read.lines);
  let plain = true;
  for (let i = 0; i < runs.length; i++) if (runs[i].href || runs[i].italic) plain = false;
  // No words and nothing to say: an empty paragraph, which readers never get and the canvas names by its type.
  if (runs.length) out.text = plain ? textOf(runs) : richText(runs, web);
  return out;
}

/** How many levels of blocks a value holds, or Infinity past what Web nests. @param {unknown} value
 * @returns {number} */
function levels(value, depth = 0, budget = { left: 20000 }) {
  if (value === null || typeof value !== 'object') return 0;
  if (depth > 6 * WEB_LEVELS || budget.left-- <= 0) return Infinity;
  const d = recordOf(value), items = d ? null : listItems(value), keys = d ? call(keysOf, undefined, [d]) : items;
  let most = 0;
  for (let i = 0; i < keys.length; i++) {
    const inner = levels(d ? d[keys[i]] : items[i], depth + 1, budget);
    if (inner > most) most = inner;
  }
  return most + (d && typeof d.type === 'string' && !isInline(d.type) ? 1 : 0);
}

/** The blocks a container holds in reading order, its own words as paragraphs; none for any other block.
 * @param {Data} d */
function blocksOf(d) {
  /** @type {unknown[]} */ const out = [], later = laterBlocks(d);
  const say = (/** @type {unknown} */ text) => { if (filled(text)) push(out, { type: 'paragraph', text }); };
  const all = (/** @type {unknown[]} */ list) => { for (let i = 0; i < list.length; i++) push(out, list[i]); };
  if (d.type === 'section' || d.type === 'terminal') {
    say(d.title);
    all(listItems(d.blocks ?? d.children));
    if (d.type === 'terminal') say(d.footer);
  } else if (holdsWords(d)) {
    push(out, d.child);
    say(d.caption);
  } else if (later.length) {
    const { slots: _, id: __, ...first } = d;
    push(out, first);
    all(later);
  }
  return out;
}

/** Whether every item is a block, few enough levels deep for Web. @param {Data} d @param {unknown[]} blocks */
function nests(d, blocks) {
  for (let i = 0; i < blocks.length; i++) if (!filled(recordOf(blocks[i])?.type)) return false;
  return blocks.length > 0 && levels(d) <= WEB_LEVELS;
}

/** The block as Web, the canvas and the published page draw it. `short`: the caller's copy left some of it out.
 * @template B @param {B} block @param {boolean} [short] @returns {B} */
export function webBlock(block, short = false) {
  const d = recordOf(block);
  if (!d || !filled(d.type) || draws(WEB, d)) return block;
  const blocks = d.binding || short ? [] : blocksOf(d);
  return /** @type {any} */ (nests(d, blocks) ? { ...sameId(d), type: 'columns', columns: [blocks] }
    : asParagraph(d, true, short));
}

/** Whether Email reads the value's words as it is stored (ops/mail-text.js). @param {unknown} value
 * @returns {boolean} */
function mailReads(value, depth = 0) {
  if (value === null || typeof value !== 'object') return true;
  if (depth > 32) return false;
  const d = recordOf(value);
  if (d && !isList(d.blocks)) {
    return d.text != null ? mailReads(d.text, depth + 1) : d.content !== undefined && mailReads(d.content, depth + 1);
  }
  const items = listItems(d ? d.blocks : value);
  for (let i = 0; i < items.length; i++) if (!mailReads(items[i], depth + 1)) return false;
  return true;
}

/** Text nodes as PortableDoc stores them, in the spelling Email and Terminal read. A paragraph keeps its links.
 * @param {any} block @param {Data} d @returns {any} */
function respelled(block, d) {
  if (d.type === 'paragraph' || d.type === 'rich-text' || d.type === 'text') {
    const value = d.text ?? d.content;
    if (mailReads(value) || paragraphRuns(value)) return block;
    const { content: _, ...rest } = d;
    return { ...rest, text: richText(broken(plainLines({ type: 'paragraph', text: value }).lines), false) };
  }
  /** @type {Data} */ const next = { ...d };
  let same = true;
  if (d.type === 'cards') {
    const items = listItems(d.items);
    next.items = [];
    for (let i = 0; i < items.length; i++) {
      const item = respelled(items[i], recordOf(items[i]) ?? {});
      push(next.items, item);
      same &&= item === items[i];
    }
    return same ? block : next;
  }
  for (let i = 0; i < WORD_KEYS.length; i++) {
    const key = WORD_KEYS[i];
    if (mailReads(d[key])) continue;
    next[key] = textOf(broken(plainLines({ type: 'paragraph', text: d[key] }).lines));
    same = false;
  }
  return same ? block : next;
}

/** The block as Email and Terminal draw it. @template B @param {B} block @returns {B} */
export function readerBlock(block) {
  const d = recordOf(block);
  if (!d || !filled(d.type)) return block;
  return draws(READER, d) ? respelled(block, d) : /** @type {any} */ (asParagraph(d, false));
}

/** Each of a section's blocks as Email and Terminal draw it. @template {{ blocks?: unknown }} S @param {S} section
 * @returns {S} */
export function readerSection(section) {
  if (!isList(section.blocks)) return section;
  /** @type {unknown[]} */ const blocks = [], items = section.blocks;
  for (let i = 0; i < items.length; i++) push(blocks, readerBlock(items[i]));
  return { ...section, blocks };
}

/** The first line of a block no surface draws itself, for its name; undefined for any other block.
 * @param {unknown} block @returns {string | undefined} */
export function plainName(block) {
  const d = recordOf(block);
  if (!d || !filled(d.type) || ((listed(WEB, d.type) || listed(READER, d.type)) && !holdsWords(d))) return undefined;
  const { lines } = plainLines(d);
  return lines.length ? trimmed(rowsOf(textOf(lines[0]))[0]) : '';
}
