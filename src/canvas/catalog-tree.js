// Constructors for the shared content tree. Only draw can insert an already rendered child.
import { measuredStyle, needsMeasure } from './reader-type.js';
import { hasText } from '../model/block-words.js';
import { apply, construct, copy, put, SavedArray } from './page-render-catalog-read.js';

/** @typedef {Record<string, unknown>} Data */
/** @typedef {{ read: import('./page-render-catalog-read.js').Reader, at: string[], article?: boolean,
 *   child: (block: Data, at: string[]) => string | HTMLElement | undefined }} Ctx */
/** @typedef {[string, string]} Attr */
/** @typedef {{ tag: string, attrs: Attr[], text: string, children: Part[], child?: string | HTMLElement }} Part */
export const MAX_DEPTH = 6;

/** @param {string} tag @param {Attr[]} [attrs] @param {string} [text] @returns {Part} */
export const part = (tag, attrs = [], text = '') => ({ tag, attrs, text, children: [], child: undefined });

/** @param {Part} parent @param {Part} node */
export function add(parent, node) {
  put(parent.children, parent.children.length, node);
  return node;
}

const MUTED = 'var(--ui-muted-foreground)';
const EYEBROW = `margin: 0; font-size: 0.875em; font-weight: 600; letter-spacing: 0.08em; `
  + `text-transform: uppercase; color: ${MUTED};`;

/** @param {string} text */
export function eyebrow(text, article = false) {
  const css = measuredStyle(text, EYEBROW, 'eyebrow', 'regular', article);
  return part('p', [['dir', 'auto'], ['style', css]], text);
}

/** @param {string} tag @param {string} text @param {string} [style] @param {string} [inner]
 * @param {boolean} [italic] */
export function line(tag, text, style = '', inner = '', italic = false) {
  // A fixed-layout table sizes the cell. Constrain the words inside it, leaving short cells unchanged.
  const cell = tag === 'th' || tag === 'td';
  if (cell && needsMeasure(text)) inner = 'span';
  const face = tag === 'summary' ? 'semibold' : italic ? 'italic' : 'regular';
  const css = inner ? style : measuredStyle(text, style, 'plain', face);
  const node = part(tag, [['dir', 'auto']], inner ? '' : text);
  if (css) put(node.attrs, 1, ['style', css]);
  if (inner) {
    const child = add(node, part(inner, [], text));
    const weight = tag === 'th' ? 'bold' : inner === 'strong' ? 'semibold' : 'regular';
    const size = measuredStyle(text, '', 'inline', weight);
    if (size) put(child.attrs, 0, ['style', size]);
  }
  return node;
}

/** @param {Ctx} c @param {Data} block @param {string} last */
export function draw(c, block, last) {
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
export function nested(parent, data, c, n = 0) {
  if (c.at.length - 1 >= MAX_DEPTH) return;
  const blocks = c.read(data.blocks), list = blocks.kind === 2 ? blocks.items : c.read(data.children).items;
  for (let i = 0; i < list.length; i++) {
    const own = c.read(list[i]);
    if (own.kind !== 1 || !hasText(own.data.type)) continue;
    const child = draw(c, copy(own.data), `${n}.${i}`);
    if (child) add(parent, child);
  }
}
