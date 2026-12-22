// Catalog content is one tree for DOM and static markup. Nested blocks go back through the respective
// block renderer. Only the HTML writer escapes stored text, and only the DOM writer creates nodes.
import { hasText } from '../model/block-words.js';
import {
  anchorHref, figureOf, isLayout, level, placeName, put, trimmed, words,
} from './page-render-catalog-read.js';
import { QUOTE } from './prose.js';
import { add, draw, eyebrow, line, MAX_DEPTH, nested, part } from './catalog-tree.js';
import { structuredParts } from './catalog-structured.js';

/** @typedef {import('./catalog-tree.js').Data} Data */
/** @typedef {import('./catalog-tree.js').Ctx} Ctx */
/** @typedef {import('./catalog-tree.js').Part} Part */
const PULL = `${QUOTE} font-style: italic;`;
const LIST = 'margin: 0; padding-inline-start: 1.5em;';
const STICKY = 'position: sticky; inset-block-start: 0;';
const GRID = 'display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); '
  + 'gap: var(--agility-gap-s, 0.5rem); margin: 0; padding: 0; list-style: none;';
const SUMMARY = 'cursor: pointer; font-weight: 600;';

/** @param {Data} part */
const ownWords = (part) => words(part.text) || words(part.content);

/** @param {Data} block @param {Ctx} c */
function toc(block, c) {
  const list = c.read(block.items).items;
  const tag = block.numbered === true ? 'ol' : 'ul';
  const nav = part('nav', [['aria-label', words(block.title) || 'Contents']]);
  if (block.sticky === true) put(nav.attrs, 1, ['style', STICKY]);
  /** @type {{ level: number, list: Part, item: Part }[]} */
  const open = [];
  let depth = 0, first = 6;
  // `depth` counts levels from the highest one listed: a page that starts at level 2 keeps levels 2 and 3 at depth 2.
  for (let i = 0; i < list.length; i++) {
    const at = level(c.read(list[i]).data.level, 1);
    if (at < first) first = at;
  }
  const deepest = first + level(block.depth, 6) - 1;
  for (let i = 0; i < list.length; i++) {
    const own = c.read(list[i]), item = own.data;
    const text = own.kind === 1 ? ownWords(item) || words(item.title) || words(item.label) : '';
    const at = level(item.level, 1);
    if (!text || at > deepest) continue;
    const anchor = item.anchor, href = hasText(anchor) ? anchorHref(trimmed(/** @type {string} */ (anchor))) : '';
    while (depth && at < open[depth - 1].level) depth--;
    const li = line('li', text, '', href ? 'a' : '');
    if (href) put(li.children[0].attrs, li.children[0].attrs.length, ['href', href]);
    if (!depth || at !== open[depth - 1].level) {
      const sub = add(depth ? open[depth - 1].item : nav, part(tag, [['style', LIST]]));
      put(open, depth++, { level: at, list: sub, item: li });
    }
    const top = open[depth - 1];
    top.item = add(top.list, li);
  }
  return depth ? nav : undefined;
}

/** @param {Data} block @param {Ctx} c */
function steps(block, c) {
  const list = c.read(block.steps).items, root = part('ol', [['style', LIST]]);
  for (let n = 0; n < list.length; n++) {
    const own = c.read(list[n]);
    if (own.kind !== 1) continue;
    const step = own.data, title = words(step.title), text = ownWords(step), li = part('li');
    if (title) add(li, line('p', title, '', 'strong'));
    if (text) add(li, line('p', text));
    nested(li, step, c, n);
    if (li.children.length) add(root, li);
  }
  return root.children.length ? root : undefined;
}

/** @param {Data} data @param {Ctx} c @param {string} label @param {number} n @param {number} count */
function details(data, c, label, n, count) {
  const root = part('details'), tabs = count >= 0;
  if (tabs) put(root.attrs, 0, ['name', `agility-tabs-${placeName(c.at)}`]);
  if (tabs ? !count : data.open === true) put(root.attrs, root.attrs.length, ['open', '']);
  add(root, line('summary', label || (tabs ? `Tab ${n + 1}` : 'More'), SUMMARY));
  nested(root, data, c, n);
  return label || root.children.length > 1 ? root : undefined;
}

/** @param {Data} block @param {Ctx} c */
function tabs(block, c) {
  const list = c.read(block.tabs).items, root = part('div', [['role', 'group']]);
  for (let n = 0; n < list.length; n++) {
    const own = c.read(list[n]);
    if (own.kind !== 1) continue;
    const label = words(own.data.label) || words(own.data.title);
    const tab = details(own.data, c, label, n, root.children.length);
    if (tab) add(root, tab);
  }
  return root.children.length ? root : undefined;
}

/** @param {Data} block @param {Ctx} c */
function gallery(block, c) {
  const layout = isLayout(block.layout) ? block.layout : 'grid';
  const root = part('figure', [['data-layout', layout], ['style', 'margin: 0;']]);
  const list = c.at.length - 1 < MAX_DEPTH ? c.read(block.items).items : c.read(null).items;
  const grid = part('ul', [['role', 'list'], ['style', GRID]]);
  for (let i = 0; i < list.length; i++) {
    const figure = figureOf(list[i], c.read), child = figure && draw(c, figure, `0.${i}`);
    if (child) add(add(grid, part('li')), child);
  }
  if (grid.children.length) add(root, grid);
  const caption = words(block.caption);
  if (caption) add(root, line('figcaption', caption));
  return root.children.length ? root : undefined;
}

/** @param {Data} data @param {Ctx} c */
export function catalogParts(data, c) {
  switch (data.type) {
    case 'eyebrow': {
      const text = ownWords(data);
      return text ? eyebrow(text, c.article) : undefined;
    }
    case 'pullquote': {
      const text = ownWords(data), root = part('blockquote', [['style', PULL]]);
      if (text) add(root, line('p', text, '', '', true));
      return text ? root : undefined;
    }
    case 'expandable': return details(data, c, words(data.summary), 0, -1);
    case 'gallery': return gallery(data, c);
    case 'steps': return steps(data, c);
    case 'tabs': return tabs(data, c);
    case 'toc': return toc(data, c);
    default: return structuredParts(data, c);
  }
}
