// The seven PortableDoc catalog blocks (type-contracts.js) as a site page draws them, each in its own markup: an
// eyebrow's small line, a pullquote's large quote, a toc's contents list, numbered steps, an expandable's details, tabs
// as details that open one at a time, and a gallery's pictures. page-render.js stays the one block renderer: its
// blockHtml calls catalogHtml with `child`, itself one level down, for each nested block and gallery picture.
// Every stored word passes through `escape`; a contents link only points at a place on this page. A part with no words
// and nothing nested is left out, and a block left with nothing to show draws '', so its cell stays empty.
import { isRecord } from '../model/binding.js';
import { hasText } from '../model/block-words.js';
import { figureSource } from '../model/bound-display.js';
import { richText } from '../model/rich-text.js';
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

/** Plain words from a string or inline runs on one line, '' when there are none. @param {unknown} value */
function words(value) {
  const text = typeof value === 'string' ? value : Array.isArray(value) || isRecord(value) ? richText(value) : '';
  return hasText(text) ? text.replace(/\s+/g, ' ').trim() : '';
}

/** A block's or a part's own words: `text`, else `content`. @param {Record<string, unknown>} part */
const ownWords = (part) => words(part.text) || words(part.content);

/** @param {unknown} value @returns {Record<string, unknown>[]} */
const records = (value) => Array.isArray(value) ? value.filter(isRecord) : [];

/** The records in a stored list, each with its index there. @param {unknown} value
 * @returns {[Record<string, unknown>, number][]} */
const indexed = (value) => Array.isArray(value)
  ? value.flatMap((item, n) => isRecord(item) ? [/** @type {[Record<string, unknown>, number]} */ ([item, n])] : [])
  : [];

/** How many levels a block is nested inside catalog blocks: 0 for a page block. @param {Opts} opts */
const depthOf = ({ at }) => at.length - 2;

/**
 * A place as one name: its parts joined by '/'. Inside a part, each backslash, '/', control character and lone
 * surrogate is written as `\u{hex}`. HTML reads a carriage return as a line feed and a NUL or a lone surrogate as
 * U+FFFD, so left as they are, two places could share one name. @param {string[]} at
 */
const placeName = (at) => at.map((part) => part.replace(/[\\/\p{Cc}\p{Cs}]/gu,
  (c) => `\\u{${/** @type {number} */ (c.codePointAt(0)).toString(16)}}`)).join('/');

/** A part's nested blocks, from `blocks`, else `children`, drawn one level down. Each sits at its own place: `n`, the
 * part's index in its block, and its own index in the list. @param {Record<string, unknown>} part @param {Opts} opts
 * @param {number} [n] */
function nested(part, opts, n = 0) {
  if (depthOf(opts) + 1 >= MAX_DEPTH) return '';
  return indexed(Array.isArray(part.blocks) ? part.blocks : part.children).filter(([block]) => hasText(block.type))
    .map(([block, i]) => opts.child(/** @type {Block} */ (block), [...opts.at, `${n}.${i}`])).join('');
}

/** An anchor as a link to its place on this page; '' when no address can carry it (a lone surrogate).
 * @param {string} anchor */
function anchorHref(anchor) {
  try {
    return `#${encodeURIComponent(anchor)}`;
  } catch {
    return '';
  }
}

/** @param {string} words @param {Opts} opts */
const line = (words, { escape }, style = '') =>
  `<p dir="auto"${style ? ` style="${style}"` : ''}>${escape(words)}</p>`;

/** @param {Block} block @param {Opts} opts */
function eyebrow(block, opts) {
  const text = ownWords(block);
  return text ? `<p ${opts.mark} data-slot="agility-eyebrow" dir="auto" style="${EYEBROW}">${opts.escape(text)}</p>`
    : '';
}

/** @param {Block} block @param {Opts} opts */
function pullquote(block, opts) {
  const text = ownWords(block);
  return text ? `<blockquote ${opts.mark} data-slot="agility-pullquote" style="${PULL}">${line(text, opts)}`
    + '</blockquote>' : '';
}

/** A heading level, 1 to 6, `fallback` for anything else. @param {unknown} value @param {number} fallback */
const level = (value, fallback) => Number.isInteger(value) ? Math.min(6, Math.max(1, Number(value))) : fallback;

/** The contents, nested by heading level, each entry a link to its heading's anchor when it has one; entries deeper
 * than `depth` are left out. @param {Block} block @param {Opts} opts */
function toc(block, { mark, escape }) {
  const deepest = level(block.depth, 6);
  const items = records(block.items).map((item) => ({
    text: ownWords(item) || words(item.title) || words(item.label), level: level(item.level, 1),
    href: hasText(item.anchor) ? anchorHref(item.anchor.trim()) : '',
  })).filter((item) => item.text && item.level <= deepest);
  if (!items.length) return '';
  const tag = block.numbered === true ? 'ol' : 'ul';
  /** @type {number[]} */ const open = [];
  let html = '';
  for (const item of items) {
    while (open.length && item.level < open[open.length - 1]) html += `</li></${tag}>`, open.pop();
    if (open.length && item.level === open[open.length - 1]) html += '</li>';
    else html += `<${tag} style="${LIST}">`, open.push(item.level);
    const text = escape(item.text);
    html += `<li dir="auto">${item.href ? `<a href="${escape(item.href)}">${text}</a>` : text}`;
  }
  html += `</li></${tag}>`.repeat(open.length);
  const name = words(block.title) || 'Contents';
  return `<nav ${mark} data-slot="agility-toc" aria-label="${escape(name)}"`
    + `${block.sticky === true ? ` style="${STICKY}"` : ''}>${html}</nav>`;
}

/** @param {Block} block @param {Opts} opts */
function steps(block, opts) {
  const drawn = indexed(block.steps).map(([step, n]) => {
    const title = words(step.title), text = ownWords(step), body = nested(step, opts, n);
    const head = title ? `<p dir="auto"><strong>${opts.escape(title)}</strong></p>` : '';
    return title || text || body ? `<li>${head}${text ? line(text, opts) : ''}${body}</li>` : '';
  }).filter(Boolean);
  return drawn.length ? `<ol ${opts.mark} data-slot="agility-steps" style="${LIST}">${drawn.join('')}</ol>` : '';
}

/** @param {string} label @param {string} body @param {Opts} opts @param {string} attrs */
const details = (label, body, opts, attrs) =>
  `<details${attrs}><summary dir="auto" style="${SUMMARY}">${opts.escape(label)}</summary>${body}</details>`;

/** @param {Block} block @param {Opts} opts */
function expandable(block, opts) {
  const summary = words(block.summary), body = nested(block, opts);
  if (!summary && !body) return '';
  return details(summary || 'More', body, opts,
    ` ${opts.mark} data-slot="agility-expandable"${block.open === true ? ' open' : ''}`);
}

/** Tabs without script: each tab a details in one group named by the block's place, so opening one closes the rest
 * of its own tabs only; the first is open. @param {Block} block @param {Opts} opts */
function tabs(block, opts) {
  const group = ` name="${opts.escape(`agility-tabs-${placeName(opts.at)}`)}"`;
  const drawn = indexed(block.tabs).map(([tab, n]) => {
    const label = words(tab.label) || words(tab.title), body = nested(tab, opts, n);
    return label || body ? { label: label || `Tab ${n + 1}`, body } : null;
  }).filter((tab) => tab !== null);
  if (!drawn.length) return '';
  const panels = drawn.map(({ label, body }, i) => details(label, body, opts, `${group}${i ? '' : ' open'}`));
  return `<div ${opts.mark} data-slot="agility-tabs" role="group">${panels.join('')}</div>`;
}

/** A gallery's pictures, each drawn as a figure by `child`, in a grid; an item with no picture and no words is left
 * out. @param {Block} block @param {Opts} opts */
function gallery(block, opts) {
  const items = Array.isArray(block.items) ? block.items : [];
  const shown = depthOf(opts) + 1 >= MAX_DEPTH ? [] : items.map((item, i) => {
    const picture = typeof item === 'string' ? { src: item } : item;
    if (!isRecord(picture)) return '';
    const figure = /** @type {Block} */ ({ ...picture, type: 'figure' });
    return figureSource(figure) || hasText(figure.alt) ? opts.child(figure, [...opts.at, `0.${i}`]) : '';
  }).filter(Boolean);
  const caption = words(block.caption);
  if (!shown.length && !caption) return '';
  const layout = typeof block.layout === 'string' && /^[a-z][a-z-]{0,23}$/.test(block.layout) ? block.layout : 'grid';
  const grid = shown.length ? `<ul role="list" style="${GRID}">${shown.map((html) => `<li>${html}</li>`).join('')}`
    + '</ul>' : '';
  return `<figure ${opts.mark} data-slot="agility-gallery" data-layout="${layout}" style="margin: 0;">${grid}`
    + `${caption ? `<figcaption dir="auto">${opts.escape(caption)}</figcaption>` : ''}</figure>`;
}

const DRAW = Object.freeze({ eyebrow, expandable, gallery, pullquote, steps, tabs, toc });

/** A catalog block's markup, '' when it has nothing to show. @param {Block} block @param {Opts} opts */
export function catalogHtml(block, opts) {
  return Object.hasOwn(DRAW, block.type) ? DRAW[/** @type {keyof typeof DRAW} */ (block.type)](block, opts) : '';
}
