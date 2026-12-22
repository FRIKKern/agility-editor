// Text nodes as PortableDoc stores them, `{ type: 'text', value }`, stop an email: ops/mail-text.js reads `text` and
// `content` only. This gives a block Email draws itself the spelling it reads, with the same words.
import { isList } from './own-data.js';
import { paragraphRuns } from './paragraph-runs.js';
import { plainRuns, richText, textOf } from './plain-runs.js';
import { itemAt, listItems, push, recordOf, sizeOf } from './plain-tools.js';

/** @typedef {import('./plain-tools.js').Data} Data */

/** The most cards read here, and the most nodes of one value. */
const MOST = 2000, MOST_NODES = 20000;
const WORD_KEYS = ['title', 'heading', 'text', 'content', 'body', 'label', 'attribution', 'caption'];

/** Whether Email reads the value's words as it is stored (ops/mail-text.js). A value of more nodes than are asked
 * here is not: it is respelled, within the limits of plain-read.js. `bound` stands for a node that a field fills and
 * nothing else. @param {unknown} value @param {boolean} [bound] @returns {boolean} */
export function mailReads(value, bound = false, depth = 0, budget = { left: MOST_NODES }) {
  if (value === null || typeof value !== 'object') return true;
  if (depth > 32 || budget.left-- <= 0) return false;
  const d = recordOf(value);
  if (d && !isList(d.blocks)) {
    if (d.text == null && d.content === undefined) return bound && !!recordOf(d.binding);
    return mailReads(d.text ?? d.content, bound, depth + 1, budget);
  }
  const list = d ? d.blocks : value, size = sizeOf(list);
  for (let i = 0; i < size; i++) if (!mailReads(itemAt(list, i), bound, depth + 1, budget)) return false;
  return true;
}

/** Text nodes as PortableDoc stores them, in the spelling Email and Terminal read. A paragraph keeps its links.
 * @param {any} block @param {Data} d @returns {any} */
export function respelled(block, d) {
  if (d.type === 'paragraph' || d.type === 'rich-text' || d.type === 'text') {
    const value = d.text ?? d.content;
    if (mailReads(value) || paragraphRuns(value)) return block;
    const { content: _, ...rest } = d;
    return { ...rest, text: richText(plainRuns(value), false) };
  }
  /** @type {Data} */ const next = { ...d };
  let same = true;
  // A longer list than is read here goes on as it is stored, to be refused or drawn as before.
  if (d.type === 'cards' && sizeOf(d.items) > MOST) return block;
  if (d.type === 'cards') {
    const items = listItems(d.items);
    next.items = [];
    for (let i = 0; i < items.length; i++) {
      const item = respelled(items[i], recordOf(items[i]) ?? {});
      push(next.items, item);
      same &&= item === items[i];
    }
    return same ? block : next;
  }
  for (let i = 0; i < WORD_KEYS.length; i++) {
    const key = WORD_KEYS[i];
    if (mailReads(d[key])) continue;
    next[key] = textOf(plainRuns(d[key]));
    same = false;
  }
  return same ? block : next;
}
