// One catalog tree for the canvas and published pages. Never parse markup on the canvas.
import { hasCardAction } from '../model/card-actions.js';
import { canvasLabel } from '../model/block-name.js';
import { hasText } from '../model/block-words.js';
import { printedAddress } from '../model/reader-words.js';
import { proseParts } from './prose.js';
import { structuredType } from './catalog-structured.js';
import { catalogParts } from './catalog-parts.js';
import { apply, construct, put, reader, SavedArray } from './page-render-catalog-read.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('./catalog-tree.js').Part} Part */
/** @typedef {import('./catalog-tree.js').Ctx} Ctx */
/** @typedef {{ mark: string, article?: boolean, pageUrl?: unknown, escape: (text: unknown) => string, at: string[],
 *   child: (block: Block, at: string[]) => string }} Opts */

export const CATALOG_TYPES = Object.freeze(['eyebrow', 'expandable', 'gallery', 'pullquote', 'steps', 'tabs', 'toc']);
const includes = Array.prototype.includes;
/** @param {unknown} type */
export const isCatalog = (type) => apply(includes, CATALOG_TYPES, [type]);

/** Keep the prose output unless it is empty or leaves a card button out. @param {Block} block */
export function usesCatalog(block) {
  if (isCatalog(block.type)) return true;
  if (!structuredType(block.type) || typeof block.heading === 'string') return false;
  if (block.type === 'cards') return hasCardAction(block);
  if (block.type === 'card' && hasText(block.title) && hasCardAction(block)) return true;
  const previous = proseParts(block, canvasLabel(block, ''));
  return 'words' in previous && !hasText(previous.words);
}

/** Only nested blocks already rendered by the caller are markup. All stored strings pass through say.
 * @param {Part} part @param {(text: string) => string} say @param {unknown} pageUrl what a path on paper starts from
 * @param {string} [mark] @returns {string} */
function html(part, say, pageUrl, mark = '') {
  if (typeof part.child === 'string') return part.child;
  let out = '<' + part.tag + mark;
  for (let i = 0; i < part.attrs.length; i++) {
    const key = part.attrs[i][0], value = part.attrs[i][1];
    const escaped = key === 'href' || key === 'name' || key === 'aria-label' ? say(value) : value;
    out += key === 'open' ? ' open' : ` ${key}="${escaped}"`;
    const paper = key === 'href' ? printedAddress(part.text, value, pageUrl) : '';
    if (paper) out += ` data-print="${say(paper)}"`;
  }
  out += '>' + (part.text ? say(part.text) : '');
  for (let i = 0; i < part.children.length; i++) out += html(part.children[i], say, pageUrl);
  return out + '</' + part.tag + '>';
}

/** @param {Block} block @param {Opts} opts */
export function catalogHtml(block, opts) {
  const read = reader(), own = read(block), o = read(opts).data, list = read(o.at);
  const escape = o.escape, draw = o.child, mark = o.mark;
  if (own.kind !== 1 || list.kind !== 2 || typeof mark !== 'string' || typeof escape !== 'function'
    || typeof draw !== 'function' || !(isCatalog(own.data.type) || structuredType(own.data.type))) return '';
  const at = /** @type {string[]} */ (construct(SavedArray, [list.items.length]));
  for (let i = 0; i < at.length; i++) {
    if (typeof list.items[i] !== 'string') return '';
    put(at, i, list.items[i]);
  }
  try {
    const tree = catalogParts(own.data, { read, at, article: o.article === true, child(inner, place) {
      const out = apply(draw, undefined, [inner, place]);
      return typeof out === 'string' ? out : '';
    } });
    return tree ? html(tree, (text) => {
      const out = apply(escape, undefined, [text]);
      if (typeof out !== 'string') throw null;
      return out;
    }, o.pageUrl, ` ${mark} data-slot="agility-${own.data.type}"`) : '';
  } catch {
    return '';
  }
}

/** @param {Event} event */
const stay = (event) => event.preventDefault();

/** @param {Document} doc @param {Part} part @returns {HTMLElement} */
function build(doc, part) {
  const child = part.child;
  const node = child && typeof child !== 'string' ? child : doc.createElement(part.tag);
  for (let i = 0; i < part.attrs.length; i++) node.setAttribute(part.attrs[i][0], part.attrs[i][1]);
  // Keep the preview readable. Only the outer block takes focus and handles selection.
  if (node.localName === 'summary' || node.localName === 'a') {
    node.tabIndex = -1;
    node.draggable = false;
    node.setAttribute('aria-disabled', 'true');
    node.addEventListener('mousedown', stay);
    node.addEventListener('click', stay);
    node.addEventListener('auxclick', stay);
  }
  if (part.text) node.textContent = part.text;
  for (let i = 0; i < part.children.length; i++) node.append(build(doc, part.children[i]));
  return node;
}

/** @param {Document} doc @param {Block} block @param {string[]} at @param {Ctx['child']} child */
export function buildCatalog(doc, block, at, child, article = false) {
  const read = reader(), tree = catalogParts(read(block).data, { read, at, child, article });
  // Do not fall back to stored prose when every card was omitted.
  if (!tree) return block.type === 'cards' ? doc.createElement('div') : undefined;
  const root = build(doc, tree);
  root.dataset.slot = 'agility-' + block.type;
  return root;
}
