// A block as a surface can show it. A type the surface draws itself comes back untouched. Any other type this editor
// knows becomes a paragraph of its words in reading order (plain-words.js), and one it doesn't know a neutral line
// (reader-parts.js), so no stored block is ever blank without a word. When more than words was there (a chart's
// shape, a film, a picture), one short line in italics after the words says so. On Web a container keeps its blocks as
// blocks. The stored block is only read: a save writes it back as it was. Built-ins are taken at load, as in
// plain-read.js.
import { isKnown } from './block-fields.js';
import { typeName } from './block-type-name.js';
import { isList } from './own-data.js';
import { broken, MORE, richText, textOf } from './plain-runs.js';
import {
  isInline, listed, listItems, names, push, recordOf, rowsOf, sizeOf, trimmed,
} from './plain-tools.js';
import { isProse, plainLines } from './plain-words.js';
import { readerParts } from './reader-parts.js';
import { respelled } from './respelled.js';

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
/** The most blocks a container keeps as blocks. */
const MOST = 2000;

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

/** Whether a list's item holds more than lists, which is all a surface draws under it. @param {Data} d */
function holdsMore(d) {
  const items = d.type === 'list' ? listItems(d.items) : [];
  for (let i = 0; i < items.length; i++) {
    const inner = listItems(recordOf(items[i])?.children);
    for (let j = 0; j < inner.length; j++) {
      const type = recordOf(inner[j])?.type;
      if (type !== 'list' && isKnown(type)) return true;
    }
  }
  return false;
}

/** Whether the table's surface draws all of the block's words. Cards have no place for a field's value, so filled
 * from one they are its words. @param {Readonly<Record<string, true>>} table
 * @param {Data} d */
const draws = (table, d) => listed(table, d.type) && !holdsWords(d) && !laterBlocks(d).length && !holdsMore(d)
  && !(d.type === 'cards' && d.binding);

/** Whether a figure's child is words, so nothing is missing from it. @param {unknown} block */
export const figureOfWords = (block) => holdsWords(recordOf(block) ?? {});

/** Whether the block's content cannot be edited here. @param {unknown} block */
export function isReadOnlyType(block) {
  const d = recordOf(block);
  return !!d && filled(d.type) && (!listed(EDITED, d.type) || holdsWords(d));
}

/** The line a reader gets after the words, or '' when the words are all there is. A type nobody knows has said its
 * neutral line already (plain-read.js). @param {Data} d @param {ReturnType<typeof plainLines>} read */
function noteOf(d, { lines, lossy }) {
  if (!isKnown(d.type) || (isProse(d.type) && !lossy)) return '';
  return `${typeName(d.type)}${lines.length ? ', shown as text only.' : ': can’t be shown here.'}`;
}

/** The block as one paragraph. Its mail intent stays. Its binding does not: the value is in the words by now, and
 * would push out the rest. Only cards, which are nothing but the value, keep it, for the field's mark. Email says
 * "Uses plain text" to the author of a type Web draws, or of a film.
 * @param {Data} d @param {boolean} web @param {boolean} [short] */
function asParagraph(d, web, short = false) {
  const read = plainLines(d), note = noteOf(d, read), intent = recordOf(d.intent);
  /** @type {Data} */ const out = { ...sameId(d), type: 'paragraph' };
  if (d.intent !== undefined) out.intent = d.intent;
  const mode = recordOf(d.binding)?.mode;
  if (d.type === 'cards' && d.binding && (mode === undefined || mode === 'text' || mode === 'rich'))
    out.binding = d.binding;
  const differs = !web && (draws(WEB, d) || d.type === 'video');
  if (differs && (d.intent === undefined || (intent && intent.fallbackKind === undefined)))
    out.intent = { ...intent, fallbackKind: 'plain-text' };
  if (read.cut || short) push(read.lines, MORE);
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
    if (most === Infinity) return most;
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
  const { shown, cut } = readerParts(block), d = recordOf(shown);
  if (!d || !filled(d.type) || (draws(WEB, d) && !cut)) return shown;
  if (cut) short = true;
  const blocks = d.binding || short || sizeOf(d.blocks ?? d.children) > MOST ? [] : blocksOf(d);
  return /** @type {any} */ (nests(d, blocks) ? { ...sameId(d), type: 'columns', columns: [blocks] }
    : asParagraph(d, true, short));
}

/** The block as Email and Terminal draw it. @template B @param {B} block @returns {B} */
export function readerBlock(block) {
  const { shown, cut } = readerParts(block), d = recordOf(shown);
  if (!d || !filled(d.type)) return shown;
  return draws(READER, d) && !cut ? respelled(shown, d) : /** @type {any} */ (asParagraph(d, false, cut));
}

/** Each of a section's blocks as Email and Terminal draw it. @template {{ blocks?: unknown }} S @param {S} section
 * @returns {S} */
export function readerSection(section) {
  if (!isList(section.blocks)) return section;
  /** @type {unknown[]} */ const blocks = [], items = section.blocks;
  for (let i = 0; i < items.length; i++) push(blocks, readerBlock(items[i]));
  return { ...section, blocks };
}

/** The first line of a block no surface draws itself, for its name; undefined for any other block, one
 * of a type nobody knows included: only its author asks for its name, and gets it from the usual fields.
 * @param {unknown} block @returns {string | undefined} */
export function plainName(block) {
  const d = recordOf(block);
  if (!d || !isKnown(d.type) || ((listed(WEB, d.type) || listed(READER, d.type)) && !holdsWords(d))) return undefined;
  const { lines } = plainLines(readerParts(d).shown, true);
  return lines.length ? trimmed(rowsOf(textOf(lines[0]))[0]) : '';
}
