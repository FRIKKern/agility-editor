// A list block's items as every surface reads them, in one place so Web, the live page, Email and Terminal cannot
// drift: the PortableDoc `list` (spec/blocks.schema.json): `ordered`, `start`, `task`, and `items`, each a string or
// number, inline runs, or `{ text | content, checked, children }` whose child lists nest below it. An item with no
// words and no nested list is left out everywhere, so numbering agrees on every surface. A bound list is not read as
// a list: it shows its field's value, or the no-value placeholder (`displayBlock`), as one paragraph.
import { isRecord } from './binding.js';
import { hasText } from './block-words.js';
import { boundField } from './bound-display.js';
import { richText } from './field-format.js';

/** @typedef {{ text: string, checked: boolean, lists: List[] }} ListItem */
/** @typedef {{ ordered: boolean, start: number, task: boolean, items: ListItem[] }} List */
/** @typedef {{ indent: number, marker: string, text: string }} ListLine */

// Lists nest at most this many levels below the block; deeper lists are left out, never drawn off the page.
const MAX_LEVELS = 6;
// Unordered markers by nesting level, as browsers draw disc, circle and square.
const BULLETS = ['•', '◦', '▪'];
const TASK = { done: '☑', open: '☐' };

const words = (/** @type {unknown} */ value) => {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value)
    : Array.isArray(value) ? richText(value) : '';
  return hasText(text) ? text.replace(/\s+/g, ' ').trim() : '';
};

/** The stored key that supplies an item's displayed text. @param {Record<string, unknown>} item */
export const listItemKey = (item) => words(item.text) ? 'text' : words(item.content) ? 'content' : 'text';

/** Read one item without skipping its position in the stored array. @param {unknown} item @param {number} level */
export function listItem(item, level = 0) {
  const entry = isRecord(item) ? item : { text: item };
  const text = words(entry[listItemKey(entry)]);
  const children = Array.isArray(entry.children) && level < MAX_LEVELS ? entry.children : [];
  const lists = children.filter((child) => isRecord(child) && child.type === 'list')
    .map((child) => read(child, level + 1)).filter((nested) => nested.items.length);
  return { text, checked: entry.checked === true, lists };
}

/** @param {Record<string, unknown>} list @param {number} level @returns {List} */
function read(list, level) {
  const items = Array.isArray(list.items) ? list.items : [];
  return {
    ordered: list.ordered === true,
    start: Number.isSafeInteger(list.start) ? Number(list.start) : 1,
    task: list.task === true,
    items: items.map((item) => listItem(item, level)).filter(({ text, lists }) => text || lists.length),
  };
}

/** The list a block draws, or null for any other block and for a bound list. @param {unknown} block */
export function listOf(block) {
  return isRecord(block) && block.type === 'list' && !boundField(block) ? read(block, 0) : null;
}

/** An item's marker: its number, a task's box, else a bullet for its level. @param {List} list */
export function listMarker(list, /** @type {number} */ index, /** @type {number} */ level) {
  if (list.task) return list.items[index].checked ? TASK.done : TASK.open;
  return list.ordered ? `${list.start + index}.` : BULLETS[level % BULLETS.length];
}

/** Every item in reading order with its nesting level and marker. @param {List} list @returns {ListLine[]} */
export function listLines(list, level = 0) {
  return list.items.flatMap((item, index) => [
    { indent: level, marker: listMarker(list, index, level), text: item.text },
    ...item.lists.flatMap((nested) => listLines(nested, level + 1))]);
}

/** A list's first words, with a fallback for editor labels. @param {List} list @param {string} [fallback] */
export function listName(list, fallback = 'List') {
  return listLines(list).find(({ text }) => text)?.text ?? fallback;
}
