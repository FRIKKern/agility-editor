// Text nodes as PortableDoc stores them, `{ type: 'text', value }`, stop an email: ops/mail-text.js reads `text` and
// `content` only. This gives a block Email draws itself the spelling it reads, with the same words.
import { isList } from './own-data.js';
import { paragraphRuns } from './paragraph-runs.js';
import { plainRuns, richText, textOf } from './plain-runs.js';
import { listItems, push, recordOf, sizeOf } from './plain-tools.js';

/** @typedef {import('./plain-tools.js').Data} Data */

/** The most cards read here. */
const MOST = 2000;
const WORD_KEYS = ['title', 'heading', 'text', 'content', 'body', 'label', 'attribution', 'caption'];

/** Whether Email reads the value's words as it is stored (ops/mail-text.js). @param {unknown} value
 * @returns {boolean} */
function mailReads(value, depth = 0) {
  if (value === null || typeof value !== 'object') return true;
  if (depth > 32) return false;
  const d = recordOf(value);
  if (d && !isList(d.blocks)) {
    return d.text != null ? mailReads(d.text, depth + 1) : d.content !== undefined && mailReads(d.content, depth + 1);
  }
  const items = listItems(d ? d.blocks : value);
  for (let i = 0; i < items.length; i++) if (!mailReads(items[i], depth + 1)) return false;
  return true;
}

/** Text nodes as PortableDoc stores them, in the spelling Email and Terminal read. A paragraph keeps its links.
 * @param {any} block @param {Data} d @returns {any} */
export function respelled(block, d) {
  if (d.type === 'paragraph' || d.type === 'rich-text' || d.type === 'text') {
    const value = d.text ?? d.content;
    if (mailReads(value) || paragraphRuns(value)) return block;
    const { content: _, binding: __, ...rest } = d;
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
    // The value is in the words now. Email would read it again from the field, as it is stored.
    delete next.binding;
    same = false;
  }
  return same ? block : next;
}
