// How Web draws a block's words, on the canvas (DOM) and on the live page (markup) side by side so the two cannot
// drift, as figure.js does for a figure: a callout's title (strong) above its body on a card (the muted tint, an
// accent rule in the primary token at its start), a metric's figure large over its label on a tile, a quote's
// large italic text above a small attribution, a list block as
// list.js draws it, and any other block as one paragraph. The parts take BarkUI's element defaults and tokens, as
// inline styles, so they add no layout.css and follow light and dark alike.
import { preferredColumn } from './reader-columns.js';
import { measureNode, measureStyle, needsMeasure, NEUTRAL_TYPE } from './reader-type.js';
import { paragraphMarkup, paragraphRuns } from '../model/paragraph-runs.js';
import { SERIF } from '../model/article.js';
import { canvasLabel } from '../model/block-name.js';
import {
  attributionLine, blockWords, cardWords, hasWordSource, headingWords, isMetric, paragraphWords,
} from '../model/block-words.js';
import { boundField, noValueText } from '../model/bound-display.js';
import { goneText } from '../model/missing-field.js';
import { listOf } from '../model/list-items.js';
import { codePieces, extraLines } from './prose-lines.js';
import { canvasHeadingStyle, leadStyle } from './lead.js';
import { buildList, listHtml } from './list.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {[tag: string, inner: string, words: string, style: string]} Line */

// Quiet text inherits the page ink for AAA contrast.
const QUIET = 'color: inherit;';
// The served and starter palettes supply the light paper. Embeds can use their own skin or override both schemes.
// An app that makes the paper see-through gives --agility-ground too: what must cover, or be seen on a scene, has that.
const LIGHT = 'var(--agility-paper-light, var(--ui-background))';
export const PAPER = `var(--agility-paper, light-dark(${LIGHT}, var(--ui-background)))`;
export const DIVIDER_STYLE = 'color: var(--ui-foreground); border: 0; border-block-start: 1px solid;';
const WRAP = 'overflow-wrap: anywhere;';
/**
 * Words fit their block at large text, set on the canvas so all its words inherit it: hyphenated in the page's
 * language, and broken anywhere only where that can't break a word (a long name or address). Only above 16 px of
 * root text: hyphenation would also move line breaks at 100 %, so there nothing applies and the parent's value stands.
 * The canvas is then also the container a heading's size is fitted to (lead.js).
 */
export const ARTICLE_WORDS = `font-family: ${SERIF}; line-height: 1.65; `
  + `font-size: var(--agility-type-body, ${NEUTRAL_TYPE.body}); `
  + `--cap: 0.85em/1.45 ${SERIF}; --ink: var(--bark-inverse-muted-pressed, var(--ui-foreground)); `
  // Short prose inherits a column. Longer runs override it in their own face, and titles share the action inset.
  + preferredColumn('regular')
  + '--inset: calc(var(--agility-gutter, var(--pad)) + max(0px, 50% - var(--pad) - var(--agility-column) / 2)); ';
export const FIT_WORDS = 'hyphens: if(style(1rem > 16px): auto); overflow-wrap: if(style(1rem > 16px): anywhere); '
  + 'container-type: if(style(1rem > 16px): inline-size);';
export const CANVAS_WORDS = `${FIT_WORDS} ${ARTICLE_WORDS} background: ${PAPER};`;
const articleStyles = `${ARTICLE_WORDS} background: ${PAPER};`.split(';').filter(Boolean).map(declaration => {
  const at = declaration.indexOf(':');
  return [declaration.slice(0, at).trim(), declaration.slice(at + 1).trim()];
});

/** Preserve viewport, theme and host properties on a reused editor canvas.
 * @param {HTMLElement} node @param {boolean} article */
export function canvasType(node, article) {
  for (let i = 0; i < articleStyles.length; i++) {
    const [key, value] = articleStyles[i];
    node.style.setProperty(key, article ? value : '');
  }
  if (!article) {
    node.style.setProperty('font-size', 'var(--agility-type-body, 1rem)');
    node.style.setProperty('--inset', 'var(--agility-gutter, var(--pad))');
  }
}
const UNIT = 'var(--ui-spacing, 0.25rem)';
/**
 * Use the next neutral tint for notes and metrics. The muted step alone is too close to the cream paper
 * in light mode and to the neutral background in dark mode.
 */
export const CARD = `background: var(--ui-muted-hover, var(--ui-muted)); ` +
  `border-inline-start: calc(${UNIT}*1) solid var(--ui-primary); ` +
  `border-radius: var(--ui-radius, 0.375rem); border-start-start-radius: 0; border-end-start-radius: 0; ` +
  `padding: calc(${UNIT}*3) calc(${UNIT}*4);`;
/** A metric's tile: the card's tint and corners with no accent rule, its figure large over a label. */
export const METRIC = 'background: var(--ui-muted-hover, var(--ui-muted)); ' +
  `border-radius: var(--ui-radius, 0.375rem); padding: calc(${UNIT}*3) calc(${UNIT}*4); ${WRAP}`;
const FIGURE = 'font-size: 2rem; line-height: 1.25; font-variant-numeric: tabular-nums;';
// The block supplies the outer gap. Only the attribution needs space inside the quote.
export const QUOTE = 'display: grid; justify-items: center; text-align: center; margin: 0; '
  + `gap: calc(${UNIT}*2); font-size: 1.5em; line-height: 1.3;`;
const SLANT = 'margin: 0; font-style: italic;';

/**
 * What to draw: a wrapper tag and its lines, or a paragraph's words. `label` stands in for a block with no words.
 * @param {Block} block @param {string} label @param {FieldTitles} [fields]
 * @returns {{ tag: string, lines: Line[], style?: string } | { tag: 'p', words: string, style: string }}
 */
export function proseParts(block, label, fields) {
  const code = block.type === 'code' && codePieces(block);
  if (code) return { tag: 'p', words: code, style: 'white-space: pre-wrap;' };
  const cards = block.type === 'cards' ? cardWords(block) : extraLines(block);
  if (cards.length) return { tag: 'div', lines: cards.map((words) => ['p', '', words, '']) };
  const parts = blockWords(block);
  if (!parts) {
    const { text, content } = block;
    // Other prose blocks still accept plain strings only.
    const words = paragraphWords(block) ?? (typeof text === 'string' ? text
      : typeof content === 'string' ? content : label);
    let style = leadStyle(block);
    if (block.type === 'paragraph' && words.includes('\n')) style += 'white-space: pre-line;';
    return { tag: 'p', words, style };
  }
  const { title, text, attribution } = parts;
  const none = hasWordSource(block.text) || hasWordSource(block.content) ? '' : label;
  if (block.type === 'quote') {
    /** @type {Line[]} */ const lines = [];
    const style = text.includes('\n') ? SLANT + 'white-space: pre-line;' : SLANT;
    if (text || none) lines.push(['p', '', text || none, style]);
    if (attribution) {
      const by = attributionLine(attribution);
      lines.push(['footer', 'small', by, needsMeasure(by) ? `${QUIET} font-size: 0.8125rem;` : QUIET]);
    }
    return { tag: 'blockquote', lines, style: QUOTE };
  }
  const metric = isMetric(block);
  /** @type {Line[]} */ const lines = title ? [['p', 'strong', title, metric ? FIGURE : '']] : [];
  if (text || (!title && none)) lines.push(['p', '', text || none, metric ? QUIET : '']);
  if (metric) return { tag: 'div', lines, style: METRIC };
  const field = boundField(block);
  const wrap = field && [noValueText(field, fields), goneText(field)].includes(text);
  return { tag: 'div', lines, style: wrap ? `${CARD} ${WRAP}` : CARD };
}

/** A heading at its level (1 to 6, 2 when it has none); a Hero's title in its lead look (lead.js).
 * @param {Document} doc @param {Block} block @param {string} label */
export function buildHeading(doc, block, label) {
  const raw = typeof block.level === 'number' ? block.level : 2;
  const level = Math.min(6, Math.max(1, Math.round(raw)));
  const heading = doc.createElement(`h${level}`);
  heading.dir = 'auto';
  heading.textContent = String(headingWords(block) ?? label);
  const style = canvasHeadingStyle(block, level);
  measureNode(heading, heading.textContent, style, 'plain', 'bold');
  return heading;
}

const richSource = block => ['paragraph', 'rich-text'].includes(block.type) ? block.text ?? block.content : null;
const wordsRuns = block => paragraphRuns(richSource(block), { readOnly: true });
/** @param {Block} block @param {boolean} article */
const paragraphRun = (block, article) => article && block.type === 'paragraph' ? 'body' : 'plain';

/** @param {Document} doc @param {Block} block @param {string} label @param {FieldTitles} [fields] */
export function buildProse(doc, block, label, fields, article = false) {
  const list = listOf(block);
  if (list) return buildList(doc, list);
  const parts = proseParts(block, label, fields);
  const root = doc.createElement(parts.tag);
  if ('words' in parts) root.dir = 'auto';
  if ('words' in parts) {
    measureNode(root, parts.words, parts.style, paragraphRun(block, article));
    const runs = wordsRuns(block);
    if (!runs) root.textContent = parts.words;
    else for (const { text, italic, href } of runs) {
      const link = href ? root.appendChild(doc.createElement('a')) : root;
      if (href) {
        link.setAttribute('href', href);
        link.addEventListener('click', event => event.preventDefault());
      }
      const line = italic ? link.appendChild(doc.createElement('em')) : link;
      line.append(text);
    }
    return root;
  }
  if (parts.style) root.setAttribute('style', parts.style);
  for (const [tag, inner, words, style] of parts.lines) {
    const line = doc.createElement(tag);
    line.dir = 'auto';
    const content = inner ? line.appendChild(doc.createElement(inner)) : line;
    content.textContent = words;
    if (inner && style) line.setAttribute('style', style);
    const face = inner === 'strong' ? 'semibold' : style.startsWith(SLANT) ? 'italic' : 'regular';
    measureNode(content, words, inner ? '' : style, inner ? 'inline' : 'plain', face);
    root.append(line);
  }
  return root;
}

/**
 * The live page's block content, the same parts as markup. `mark` is the block's data attribute, `escape` the page's
 * escaper. Only the editor supplies a type name for a block with no authored words.
 * @param {Block} block
 * @param {{ mark: string, escape: (text: unknown) => string, fields?: FieldTitles, article?: boolean,
 *   paper?: (words: string, href: string) => string }} opts
 */
export function proseHtml(block, { mark, escape, fields, article = false, paper }) {
  const list = listOf(block);
  if (list) return listHtml(list, { mark, escape });
  const label = canvasLabel(block, ''), parts = proseParts(block, label, fields);
  const style = parts.style ? ` style="${parts.style}"` : '';
  if ('words' in parts) {
    const size = measureStyle(parts.words, parts.style, paragraphRun(block, article));
    const body = paragraphMarkup(richSource(block), escape, undefined, paper, { readOnly: true })
      ?? escape(parts.words);
    return `<${parts.tag} ${mark} dir="auto"${size}>${body}</${parts.tag}>`;
  }
  const inner = parts.lines.map(([tag, wrap, words, style]) => {
    const inline = wrap ? measureStyle(words, '', 'inline', wrap === 'strong' ? 'semibold' : 'regular') : '';
    const text = wrap ? `<${wrap}${inline}>${escape(words)}</${wrap}>` : escape(words);
    const face = style.startsWith(SLANT) ? 'italic' : 'regular';
    const size = wrap ? (style ? ` style="${style}"` : '') : measureStyle(words, style, 'plain', face);
    return `<${tag} dir="auto"${size}>${text}</${tag}>`;
  }).join('');
  return `<${parts.tag} ${mark}${style}>${inner}</${parts.tag}>`;
}
