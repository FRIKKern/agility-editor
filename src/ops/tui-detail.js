import { typeName } from '../model/block-type-name.js';
import { attributionLine, blockWords, cardWords, hasText } from '../model/block-words.js';
import { leads } from './tui-callout.js';
import { wrap } from './tui-cells.js';
import { formDetail } from './tui-form.js';
import { listRows, paneList } from './tui-list.js';

/** @typedef {import('./tui-render.js').TuiNode} TuiNode */

/** @param {unknown[]} values */
export function firstText(values) {
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const text = value.replace(/[\s\p{White_Space}\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim();
    if (hasText(text)) return text;
  }
  return '';
}

/** The words a pane's label rows show. @param {TuiNode} node */
export function paneLabel(node) {
  if (node.title === '') return '';
  const { block } = node;
  return firstText([node.title, node.label, node.heading, node.text, block?.heading, block?.text, block?.title,
    block?.label]) || typeName(node.type ?? block?.type);
}

/**
 * The words a pane shows below its label, each its own paragraph after a blank row: a callout's title and body and a
 * quote's text and attribution, less the one the label already shows; a form's intro, field rows and submit row
 * (`tui-form.js`; a `\n` starts a row of its own). Other blocks have none.
 * @param {TuiNode} node @returns {string[]}
 */
export function paneDetail(node) {
  const form = formDetail(node.block);
  if (form) return form;
  const cards = cardWords(node.block).map((words) => firstText([words]));
  if (cards.length) return cards[0] === paneLabel(node) ? cards.slice(1) : cards;
  const parts = blockWords(node.block), label = paneLabel(node);
  if (!parts) return [];
  const { title, text, attribution } = parts;
  return [title, text, attribution && attributionLine(attribution)]
    .map((value) => firstText([value])).filter((value) => value && value !== label);
}

/** Fit the pane's paragraphs and list items to its width. @param {TuiNode} node @param {number} cols */
export function* detailRows(node, cols) {
  const { block } = node;
  const [lead, between] = leads(node.type ?? block?.type);
  for (const words of paneDetail(node)) {
    yield between;
    for (const line of words.split('\n').flatMap((row) => wrap(row, cols - lead.length))) yield lead + line;
  }
  const list = paneList(node);
  if (list) yield* listRows(list, cols);
}
