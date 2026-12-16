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
 * `mark` is the block's data attribute, `escape` the page's escaper, `depth` how deep the block is nested and `child`
 * draws one nested block, '' for a block readers miss.
 * @typedef {{ mark: string, escape: (text: unknown) => string, depth: number, child: (block: Block) => string }} Opts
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

/** A part's nested blocks, from `blocks`, else `children`, drawn one level down. @param {Record<string, unknown>} part
 * @param {Opts} opts */
function nested(part, { depth, child }) {
  if (depth + 1 >= MAX_DEPTH) return '';
  const list = Array.isArray(part.blocks) ? part.blocks : part.children;
  return records(list).filter((block) => hasText(block.type))
    .map((block) => child(/** @type {Block} */ (block))).join('');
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
    anchor: hasText(item.anchor) ? item.anchor.trim() : '',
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
    html += `<li dir="auto">${item.anchor
      ? `<a href="#${escape(encodeURIComponent(item.anchor))}">${text}</a>` : text}`;
  }
  html += `</li></${tag}>`.repeat(open.length);
  const name = words(block.title) || 'Contents';
  return `<nav ${mark} data-slot="agility-toc" aria-label="${escape(name)}"`
    + `${block.sticky === true ? ` style="${STICKY}"` : ''}>${html}</nav>`;
}

/** @param {Block} block @param {Opts} opts */
function steps(block, opts) {
  const drawn = records(block.steps).map((step) => {
    const title = words(step.title), text = ownWords(step), body = nested(step, opts);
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

/** Tabs without script: each tab a details in one named group, so opening one closes the rest; the first is open.
 * @param {Block} block @param {Opts} opts */
function tabs(block, opts) {
  const group = ` name="${opts.escape(`agility-tabs-${String(block.id ?? opts.depth)}`)}"`;
  const drawn = records(block.tabs).map((tab, i) => {
    const label = words(tab.label) || words(tab.title), body = nested(tab, opts);
    return label || body ? { label: label || `Tab ${i + 1}`, body } : null;
  }).filter((tab) => tab !== null);
  if (!drawn.length) return '';
  const panels = drawn.map(({ label, body }, i) => details(label, body, opts, `${group}${i ? '' : ' open'}`));
  return `<div ${opts.mark} data-slot="agility-tabs" role="group">${panels.join('')}</div>`;
}

/** A gallery's pictures, each drawn as a figure by `child`, in a grid; an item with no picture and no words is left
 * out. @param {Block} block @param {Opts} opts */
function gallery(block, opts) {
  const items = Array.isArray(block.items) ? block.items : [];
  const shown = opts.depth + 1 >= MAX_DEPTH ? [] : items
    .map((item) => typeof item === 'string' ? { src: item } : item).filter(isRecord)
    .map((item) => /** @type {Block} */ ({ ...item, type: 'figure' }))
    .filter((item) => figureSource(item) || hasText(item.alt)).map(opts.child).filter(Boolean);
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
