// How Email draws a list block: a real list a screen reader announces, `<ol start>` for a numbered one and `<ul>`
// for the rest, each nested list inside its item (mail-list-style.js). A task item keeps its box in its words ("☐"),
// as no mail app draws a checkbox. Numbering, markers and nesting come from the same reader as Web and Terminal
// (list-items.js), and the plain-text part writes the same markers as words ("•", "3."). A bound list is not drawn
// here: it shows its field's words as a paragraph.
import { listMarker, listOf } from '../model/list-items.js';
import { LIST_ITEM, listBox } from './mail-list-style.js';
import { escape } from './mail-markup.js';

/** @typedef {import('../model/list-items.js').List} List */

/** @param {List} list @param {number} level @returns {string} */
function draw(list, level) {
  const numbered = list.ordered && !list.task;
  const tag = numbered ? 'ol' : 'ul';
  const start = numbered && list.start !== 1 ? ` start="${list.start}"` : '';
  const items = list.items.map(({ text, lists }, index) => {
    const words = list.task ? `${listMarker(list, index, level)}${text && ` ${text}`}` : text;
    const nested = lists.map((child) => draw(child, level + 1)).join('');
    return `<li${LIST_ITEM}><div dir="auto">${escape(words)}</div>${nested}</li>`;
  });
  const kind = numbered ? 'decimal' : list.task ? 'none' : undefined;
  return `<${tag}${start}${listBox(level, kind)}>${items.join('')}</${tag}>`;
}

/**
 * The list, or undefined when the content is a bound list (the caller draws its words instead). An unbound list
 * with no items draws one empty paragraph so its row keeps its place.
 * @param {Record<string, unknown>} content the mail node's content, the block without its id and type
 * @returns {string | undefined}
 */
export function mailList(content) {
  const list = listOf({ ...content, type: 'list' });
  if (!list) return;
  return list.items.length ? draw(list, 0) : '<p></p>';
}
