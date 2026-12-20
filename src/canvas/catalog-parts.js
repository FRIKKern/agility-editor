// Catalog content is one tree for DOM and static markup. Nested blocks go back through the respective
// block renderer. Only the HTML writer escapes stored text, and only the DOM writer creates nodes.
import { hasText } from '../model/block-words.js';
import {
  anchorHref, apply, construct, copy, figureOf, isLayout, level, placeName, put, SavedArray, trimmed, words,
} from './page-render-catalog-read.js';
import { QUOTE } from './prose.js';
import { measuredStyle } from './reader-type.js';

/** @typedef {Record<string, unknown>} Data */
/** @typedef {{ read: import('./page-render-catalog-read.js').Reader, at: string[],
 *   child: (block: Data, at: string[]) => string | HTMLElement | undefined }} Ctx */
/** @typedef {[string, string]} Attr */
/** @typedef {{ tag: string, attrs: Attr[], text: string, children: Part[], child?: string | HTMLElement }} Part */
const MAX_DEPTH = 6;
const MUTED = 'var(--ui-muted-foreground)';
const EYEBROW = `margin: 0; font-size: 0.875em; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; `
  + `color: ${MUTED};`;
const PULL = `${QUOTE} margin: 0; font-size: 1.5em; line-height: 1.3; font-style: italic;`;
const LIST = 'margin: 0; padding-inline-start: 1.5em;';
const STICKY = 'position: sticky; inset-block-start: 0;';
const GRID = 'display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); '
  + 'gap: var(--agility-gap-s, 0.5rem); margin: 0; padding: 0; list-style: none;';
const SUMMARY = 'cursor: pointer; font-weight: 600;';

/** @param {string} tag @param {Attr[]} [attrs] @param {string} [text] @returns {Part} */
const part = (tag, attrs = [], text = '') => ({ tag, attrs, text, children: [], child: undefined });

/** @param {Part} parent @param {Part} node */
function add(parent, node) {
  put(parent.children, parent.children.length, node);
  return node;
}

/** @param {string} tag @param {string} text @param {string} [style] @param {string} [inner]
 * @param {boolean} [italic] */
function line(tag, text, style = '', inner = '', italic = false) {
  const face = tag === 'summary' ? 'semibold' : italic ? 'italic' : 'regular';
  const css = inner ? style : measuredStyle(text, style, style === EYEBROW ? 'eyebrow' : 'plain', face);
  const node = part(tag, [['dir', 'auto']], inner ? '' : text);
  if (css) put(node.attrs, 1, ['style', css]);
  if (inner) {
    const child = add(node, part(inner, [], text));
    const size = measuredStyle(text, '', 'inline', inner === 'strong' ? 'semibold' : 'regular');
    if (size) put(child.attrs, 0, ['style', size]);
  }
  return node;
}

/** @param {Data} part */
const ownWords = (part) => words(part.text) || words(part.content);

/** @param {Ctx} c @param {Data} block @param {string} last */
function draw(c, block, last) {
  if (c.at.length - 1 >= MAX_DEPTH) return;
  const place = /** @type {string[]} */ (construct(SavedArray, [c.at.length + 1]));
  for (let i = 0; i < c.at.length; i++) put(place, i, c.at[i]);
  put(place, c.at.length, last);
  const node = part('');
  try {
    node.child = apply(c.child, undefined, [block, place]);
    if (node.child) return node;
  } catch { /* A refused child leaves no words. */ }
}

/** @param {Part} parent @param {Data} data @param {Ctx} c @param {number} [n] */
function nested(parent, data, c, n = 0) {
  if (c.at.length - 1 >= MAX_DEPTH) return;
  const blocks = c.read(data.blocks), list = blocks.kind === 2 ? blocks.items : c.read(data.children).items;
  for (let i = 0; i < list.length; i++) {
    const own = c.read(list[i]);
    if (own.kind !== 1 || !hasText(own.data.type)) continue;
    const child = draw(c, copy(own.data), `${n}.${i}`);
    if (child) add(parent, child);
  }
}

/** @param {Data} block @param {Ctx} c */
function toc(block, c) {
  const deepest = level(block.depth, 6), list = c.read(block.items).items;
  const tag = block.numbered === true ? 'ol' : 'ul';
  const nav = part('nav', [['aria-label', words(block.title) || 'Contents']]);
  if (block.sticky === true) put(nav.attrs, 1, ['style', STICKY]);
  /** @type {{ level: number, list: Part, item: Part }[]} */
  const open = [];
  let depth = 0;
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
      return text ? line('p', text, EYEBROW) : undefined;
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
  }
}
