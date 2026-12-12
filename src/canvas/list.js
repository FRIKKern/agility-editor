// How Web draws a list block, on the canvas (DOM) and on the live page (markup) side by side so the two cannot drift,
// as prose.js and figure.js do: a native `<ul>`, or `<ol>` with its `start`, one `<li>` per item with its nested lists
// inside it. A task list keeps the box glyphs Email and Terminal draw and drops the browser's bullets. Markers,
// indents and spacing are BarkUI's element defaults, so the list adds no layout.css and follows light and dark alike.
import { listMarker } from '../model/list-items.js';

/** @typedef {import('../model/list-items.js').List} List */

const TASK_STYLE = 'list-style: none;';

/** @param {List} list @param {number} index @param {number} level */
const itemWords = (list, index, level) =>
  list.task ? `${listMarker(list, index, level)} ${list.items[index].text}` : list.items[index].text;

/** @param {List} list */
const tagOf = (list) => list.ordered && !list.task ? 'ol' : 'ul';

/** @param {List} list @returns {[string, string][]} */
function attributes(list) {
  /** @type {[string, string][]} */ const attrs = [];
  if (tagOf(list) === 'ol' && list.start !== 1) attrs.push(['start', String(list.start)]);
  if (list.task) attrs.push(['style', TASK_STYLE], ['role', 'list']);
  return attrs;
}

/** The canvas list. @param {Document} doc @param {List} list */
export function buildList(doc, list, level = 0) {
  const root = doc.createElement(tagOf(list));
  for (const [name, value] of attributes(list)) root.setAttribute(name, value);
  list.items.forEach((item, index) => {
    const li = doc.createElement('li');
    // Each item's words have their own direction without moving the list marker or the nested items.
    const words = doc.createElement('div');
    words.dir = 'auto';
    words.textContent = itemWords(list, index, level);
    li.append(words);
    for (const nested of item.lists) li.append(buildList(doc, nested, level + 1));
    root.append(li);
  });
  return root;
}

/**
 * The live page's list, the same parts as markup. `mark` is the block's data attribute (outer list only), `escape`
 * the page's escaper. @param {List} list @param {{ mark?: string, escape: (text: unknown) => string }} opts
 */
export function listHtml(list, { mark, escape }, level = 0) {
  const tag = tagOf(list);
  const attrs = attributes(list).map(([name, value]) => ` ${name}="${escape(value)}"`).join('');
  const items = list.items.map((item, index) => `<li><div dir="auto">${escape(itemWords(list, index, level))}</div>`
    + `${item.lists.map((nested) => listHtml(nested, { escape }, level + 1)).join('')}</li>`).join('');
  return `<${tag}${mark ? ` ${mark}` : ''}${attrs}>${items}</${tag}>`;
}
