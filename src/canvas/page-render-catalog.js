// The seven PortableDoc catalog blocks (type-contracts.js) as a site page draws them, each in its own markup: an
// eyebrow's small line, a pullquote's large quote, a toc's contents list, numbered steps, an expandable's details, tabs
// as details that open one at a time, and a gallery's pictures. page-render.js stays the one block renderer: its
// blockHtml calls catalogHtml with `child`, itself one level down, for each nested block and gallery picture.
// Every stored word passes through `escape`; a contents link only points at a place on this page. A part with no words
// and nothing nested is left out, and a block left with nothing to show draws '', so its cell stays empty.
// All reads go through page-render-catalog-read.js: own data once per call, built-ins taken at load, nested blocks
// and pictures handed on as copies with no prototype.
import { hasText } from '../model/block-words.js';
import {
  anchorHref, apply, construct, copy, figureOf, isLayout, level, placeName, put, reader, SavedArray, trimmed, words,
} from './page-render-catalog-read.js';
import { measureStyle } from './reader-type.js';
import { QUOTE } from './prose.js';

/** @typedef {import('../model/types.js').Block} Block */
/**
 * `mark` is the block's data attribute, `escape` the page's escaper, `at` its place on the page (its section's id, its
 * own id, then one part per level it is nested) and `child` draws one nested block at its place, '' for a block
 * readers miss.
 * @typedef {{ mark: string, escape: (text: unknown) => string, at: string[],
 *   child: (block: Block, at: string[]) => string }} Opts
 */

export const CATALOG_TYPES = Object.freeze(['eyebrow', 'expandable', 'gallery', 'pullquote', 'steps', 'tabs', 'toc']);

// Blocks nest at most this many levels inside a catalog block; deeper ones are left out, never drawn off the page.
const MAX_DEPTH = 6;
const MUTED = 'var(--ui-muted-foreground)';
const EYEBROW = `margin: 0; font-size: 0.875em; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; `
  + `color: ${MUTED};`;
const PULL = `${QUOTE} margin: 0; font-size: 1.5em; line-height: 1.3; font-style: italic;`;
const LIST = 'margin: 0; padding-inline-start: 1.5em;';
const STICKY = 'position: sticky; inset-block-start: 0;';
const GRID = 'display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 12rem), 1fr)); '
  + 'gap: var(--agility-gap-s, 0.5rem); margin: 0; padding: 0; list-style: none;';
const SUMMARY = 'cursor: pointer; font-weight: 600;';

/** @typedef {import('./page-render-catalog-read.js').Reader} Reader */
/** @typedef {Record<string, unknown>} Data */
/** One call's reader, mark, escaper, place and child drawer, each read once from the options.
 * @typedef {{ read: Reader, mark: string, escape: (text: string) => string, at: string[],
 *   child: (block: Data, at: string[]) => string }} Ctx */

/** What an escaper that returns no text throws; caught in catalogHtml, so the block draws ''. */
const NO_TEXT = Object.freeze({ __proto__: null });

/** A block's or a part's own words: `text`, else `content`. @param {Data} part */
const ownWords = (part) => words(part.text) || words(part.content);

/** One nested block drawn by `child` at the place `last` one level down; '' when it draws nothing or throws.
 * @param {Ctx} c @param {Data} block @param {string} last */
function draw(c, block, last) {
  const place = /** @type {string[]} */ (construct(SavedArray, [c.at.length + 1]));
  for (let i = 0; i < c.at.length; i++) put(place, i, c.at[i]);
  put(place, c.at.length, last);
  try {
    const html = apply(c.child, undefined, [block, place]);
    return typeof html === 'string' ? html : '';
  } catch {
    return '';
  }
}

/** Whether nesting one more level stays within MAX_DEPTH (the place is the section, the block, one part per level).
 * @param {Ctx} c */
const roomBelow = (c) => c.at.length - 1 < MAX_DEPTH;

/** A part's nested blocks, from `blocks` when it is a list, else `children`, each a copy drawn one level down at
 * `n.i`: `n` the part's index in its block, `i` its own in the list. @param {Data} part @param {Ctx} c
 * @param {number} [n] */
function nested(part, c, n = 0) {
  if (!roomBelow(c)) return '';
  const blocks = c.read(part.blocks), list = blocks.kind === 2 ? blocks.items : c.read(part.children).items;
  let html = '';
  for (let i = 0; i < list.length; i++) {
    const own = c.read(list[i]);
    if (own.kind === 1 && hasText(own.data.type)) html += draw(c, copy(own.data), `${n}.${i}`);
  }
  return html;
}

/** @param {string} text @param {Ctx} c */
const line = (text, c, style = '') => `<p dir="auto"${measureStyle(text, style)}>${c.escape(text)}</p>`;

/** @param {Data} block @param {Ctx} opts */
function eyebrow(block, opts) {
  const text = ownWords(block);
  return text ?
    `<p ${opts.mark} data-slot="agility-eyebrow" dir="auto"${measureStyle(text, EYEBROW)}>${opts.escape(text)}</p>`
    : '';
}

/** @param {Data} block @param {Ctx} c */
function pullquote(block, c) {
  const text = ownWords(block);
  return text ? `<blockquote ${c.mark} data-slot="agility-pullquote" style="${PULL}">${line(text, c)}</blockquote>`
    : '';
}

/** The contents, nested by heading level, each entry a link to its heading's anchor when it has one; entries deeper
 * than `depth` are left out. @param {Data} block @param {Ctx} c */
function toc(block, c) {
  const deepest = level(block.depth, 6), list = c.read(block.items).items;
  const tag = block.numbered === true ? 'ol' : 'ul';
  // Levels only rise inside, so at most six are open.
  const open = /** @type {number[]} */ (construct(SavedArray, [6]));
  let depth = 0, html = '';
  for (let i = 0; i < list.length; i++) {
    const own = c.read(list[i]), item = own.data;
    const text = own.kind === 1 ? ownWords(item) || words(item.title) || words(item.label) : '';
    const at = level(item.level, 1);
    if (!text || at > deepest) continue;
    const anchor = item.anchor, href = hasText(anchor) ? anchorHref(trimmed(/** @type {string} */ (anchor))) : '';
    for (; depth && at < open[depth - 1]; depth -= 1) html += `</li></${tag}>`;
    if (depth && at === open[depth - 1]) html += '</li>';
    else {
      html += `<${tag} style="${LIST}">`;
      put(open, depth, at);
      depth += 1;
    }
    const said = c.escape(text);
    html += `<li dir="auto"${measureStyle(text)}>${href ? `<a href="${c.escape(href)}">${said}</a>` : said}`;
  }
  if (!html) return '';
  for (; depth; depth -= 1) html += `</li></${tag}>`;
  const name = words(block.title) || 'Contents';
  return `<nav ${c.mark} data-slot="agility-toc" aria-label="${c.escape(name)}"`
    + `${block.sticky === true ? ` style="${STICKY}"` : ''}>${html}</nav>`;
}

/** @param {Data} block @param {Ctx} c */
function steps(block, c) {
  const list = c.read(block.steps).items;
  let html = '';
  for (let n = 0; n < list.length; n++) {
    const own = c.read(list[n]);
    if (own.kind !== 1) continue;
    const step = own.data, title = words(step.title), text = ownWords(step), body = nested(step, c, n);
    if (!title && !text && !body) continue;
    const head = title ? `<p dir="auto"${measureStyle(title)}><strong>${c.escape(title)}</strong></p>` : '';
    html += `<li>${head}${text ? line(text, c) : ''}${body}</li>`;
  }
  return html ? `<ol ${c.mark} data-slot="agility-steps" style="${LIST}">${html}</ol>` : '';
}

/** @param {string} label @param {string} body @param {Ctx} c @param {string} attrs */
const details = (label, body, c, attrs) =>
  `<details${attrs}><summary dir="auto"${measureStyle(label, SUMMARY)}>${c.escape(label)}</summary>${body}</details>`;

/** @param {Data} block @param {Ctx} c */
function expandable(block, c) {
  const summary = words(block.summary), body = nested(block, c);
  if (!summary && !body) return '';
  return details(summary || 'More', body, c,
    ` ${c.mark} data-slot="agility-expandable"${block.open === true ? ' open' : ''}`);
}

/** Tabs without script: each tab a details in one group named by the block's place, so opening one closes the rest
 * of its own tabs only; the first is open. @param {Data} block @param {Ctx} c */
function tabs(block, c) {
  const group = ` name="${c.escape(`agility-tabs-${placeName(c.at)}`)}"`, list = c.read(block.tabs).items;
  let html = '', i = 0;
  for (let n = 0; n < list.length; n++) {
    const own = c.read(list[n]);
    if (own.kind !== 1) continue;
    const label = words(own.data.label) || words(own.data.title), body = nested(own.data, c, n);
    if (label || body) html += details(label || `Tab ${n + 1}`, body, c, `${group}${i ? '' : ' open'}`), i += 1;
  }
  return html ? `<div ${c.mark} data-slot="agility-tabs" role="group">${html}</div>` : '';
}

/** A gallery's pictures, each drawn as a figure by `child`, in a grid; an item with no picture and no words is left
 * out. @param {Data} block @param {Ctx} c */
function gallery(block, c) {
  const list = roomBelow(c) ? c.read(block.items).items : c.read(null).items;
  let grid = '';
  for (let i = 0; i < list.length; i++) {
    const figure = figureOf(list[i], c.read), html = figure ? draw(c, figure, `0.${i}`) : '';
    if (html) grid += `<li>${html}</li>`;
  }
  const caption = words(block.caption);
  if (!grid && !caption) return '';
  const layout = isLayout(block.layout) ? block.layout : 'grid';
  return `<figure ${c.mark} data-slot="agility-gallery" data-layout="${layout}" style="margin: 0;">`
    + `${grid ? `<ul role="list" style="${GRID}">${grid}</ul>` : ''}`
    + `${caption ? `<figcaption dir="auto"${measureStyle(caption)}>${c.escape(caption)}</figcaption>` : ''}</figure>`;
}

/** The place in the options, a fresh list of its strings, else null. @param {Reader} read @param {unknown} value */
function placeOf(read, value) {
  const list = read(value).items;
  const at = /** @type {string[]} */ (construct(SavedArray, [list.length]));
  for (let i = 0; i < list.length; i++) {
    if (typeof list[i] !== 'string') return null;
    put(at, i, list[i]);
  }
  return read(value).kind === 2 ? at : null;
}

/** A catalog block's markup, '' when it has nothing to show. The block, its parts and the options are read as own
 * data once per call; an escaper that throws or returns no text draws '', and a child that does draws nothing.
 * @param {Block} block @param {Opts} opts */
export function catalogHtml(block, opts) {
  const read = reader(), own = read(block), o = read(opts).data, at = placeOf(read, o.at);
  const escape = o.escape, child = o.child, mark = o.mark;
  if (own.kind !== 1 || at === null || typeof mark !== 'string' || typeof escape !== 'function'
    || typeof child !== 'function') return '';
  const draws = /** @type {Ctx['child']} */ (/** @type {unknown} */ (child));
  const c = /** @type {Ctx} */ ({ __proto__: null, read, mark, at, child: draws, escape(/** @type {string} */ text) {
    const out = apply(escape, undefined, [text]);
    if (typeof out !== 'string') throw NO_TEXT;
    return out;
  } });
  const data = own.data;
  try {
    switch (data.type) {
      case 'eyebrow': return eyebrow(data, c);
      case 'expandable': return expandable(data, c);
      case 'gallery': return gallery(data, c);
      case 'pullquote': return pullquote(data, c);
      case 'steps': return steps(data, c);
      case 'tabs': return tabs(data, c);
      case 'toc': return toc(data, c);
      default: return '';
    }
  } catch {
    return '';
  }
}
