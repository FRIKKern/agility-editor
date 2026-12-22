// A block as Web shows it: the canvas, the published page and /live. A type Web draws itself comes back untouched. Any
// other type this editor knows becomes a paragraph of its words in reading order (plain-words.js), and one it doesn't
// know a neutral line, so no stored block is ever blank without a word. When more than words was there (a chart's
// shape, a film, a picture), one short line in italics after the words says so. A container keeps its blocks as
// blocks. The stored block is only read: a save writes it back as it was. Built-ins are taken at load, as in
// plain-read.js. Email, Terminal and the export don't read this file.
import { displayBlock } from './bound-display.js';
import { contentOf, isKnown } from './content-fields.js';
import { liveParts } from './live-parts.js';
import { olderName } from './older-names.js';
import { broken, MORE, richText, textOf } from './plain-runs.js';
import {
  isInline, listed, listItems, names, push, recordOf, rowsOf, sizeOf, trimmed,
} from './plain-tools.js';
import { isProse, plainLines } from './plain-words.js';
import { shownParts } from './unknown-blocks.js';

/** @typedef {import('./types.js').Block} Block */
/** @typedef {import('./plain-read.js').Run} Run */
/** @typedef {import('./plain-read.js').Data} Data */

const keysOf = Object.keys, call = Reflect.apply;
const { get: readingOf, set: keepReading } = WeakMap.prototype;
const { get: mapGet, set: mapSet, has: mapHas } = Map.prototype;
/** The types Web draws itself. */
const WEB = names(['action', 'button', 'callout', 'card', 'cards', 'code', 'columns', 'custom', 'divider', 'embed',
  'expandable', 'eyebrow', 'field-bound', 'figure', 'form', 'gallery', 'heading', 'hero', 'image', 'link', 'list',
  'media', 'paragraph', 'pullquote', 'quote', 'rich-text', 'steps', 'table', 'tabs', 'text', 'toc']);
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

/** The blocks after a callout's first paragraph, as PortableDoc keeps them, which Web doesn't draw. @param {Data} d */
const laterBlocks = (d) => d.type === 'callout' && !d.binding ? listItems(recordOf(d.slots)?.body) : [];

/** Whether Web draws all of the block's words itself. @param {Data} d */
const draws = (d) => listed(WEB, d.type) && !holdsWords(d) && !laterBlocks(d).length;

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
  return `${olderName(d.type)}${lines.length ? ', shown as text only.' : ': can’t be shown here.'}`;
}

/** The block as one paragraph. Its binding goes: the value is in the words by now, and would push out the rest.
 * @param {Data} d @param {boolean} short */
function asParagraph(d, short) {
  const read = plainLines(d), note = noteOf(d, read);
  /** @type {Data} */ const out = { ...sameId(d), type: 'paragraph' };
  if (read.cut || short) push(read.lines, MORE);
  if (note) push(read.lines, [{ text: note, italic: true }]);
  const runs = broken(read.lines);
  let plain = true;
  for (let i = 0; i < runs.length; i++) if (runs[i].href || runs[i].italic) plain = false;
  // No words and nothing to say: an empty paragraph, which readers never get and the canvas names by its type.
  if (runs.length) out.text = plain ? textOf(runs) : richText(runs);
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
    say(contentOf(d, 400).name);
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

/** A block inside another as Web draws it. @param {any} block @returns {any} */
function inside(block) {
  const d = recordOf(block);
  return !d || draws(d) ? block : webBlock(block);
}

/** The block as Web draws it. `short`: the caller's copy left some of it out.
 * @template B @param {B} block @param {boolean} [short] @returns {B} */
export function webBlock(block, short = false) {
  const d = recordOf(block);
  if (!d || !filled(d.type)) return block;
  if (draws(d)) return shownParts(block, inside);
  const blocks = d.binding || short || sizeOf(d.blocks ?? d.children) > MOST ? [] : blocksOf(d);
  if (!nests(d, blocks)) return /** @type {any} */ (asParagraph(d, short));
  // `group` names the block's type for a screen reader (canvas/catalog-structured.js), so no block inside it has to.
  return /** @type {any} */ (shownParts({ ...sameId(d), type: 'columns', columns: [{ group: d.type, blocks }] },
    inside));
}

/** What each block became in one reading of a page (reader-words.js), whose copies are shared and never change.
 * @type {WeakMap<object, Map<unknown, any>>} */
const READINGS = new WeakMap();
/** The block with its field's value in it, and the values of the blocks inside it, as Web draws it.
 * @template {import('./binding.js').BindingBlock} B @param {B} block @param {import('./binding.js').DocValues} [doc]
 * @param {import('./bound-display.js').FieldTitles} [fields] @param {boolean} [short] @param {object} [reading]
 * @returns {B} */
export function shownBlock(block, doc, fields, short, reading) {
  const done = reading && (call(readingOf, READINGS, [reading]) ?? new Map());
  if (done && call(mapHas, done, [block])) return call(mapGet, done, [block]);
  const shown = webBlock(displayBlock(liveParts(block, doc ?? {}), doc, fields), short);
  if (done) {
    call(mapSet, done, [block, shown]);
    call(keepReading, READINGS, [reading, done]);
  }
  return shown;
}

/** The first line of a block Web doesn't draw itself, for its name; undefined for any other block, one
 * of a type nobody knows included: only its author asks for its name, and gets it from the usual fields.
 * @param {unknown} block @returns {string | undefined} */
export function plainName(block) {
  const d = recordOf(block);
  if (!d || !isKnown(d.type) || (listed(WEB, d.type) && !holdsWords(d))) return undefined;
  const { lines } = plainLines(d, true);
  return lines.length ? trimmed(rowsOf(textOf(lines[0]))[0]) : '';
}
