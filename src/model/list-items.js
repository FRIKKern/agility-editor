// A list block's items as every surface reads them, in one place so Web, the live page, Email and Terminal cannot
// drift: the PortableDoc `list` (spec/blocks.schema.json): `ordered`, `start`, `task`, and `items`, each a string or
// number, inline runs, or `{ text | content, checked, children }` whose child lists nest below it. An item with no
// words and no nested list is left out everywhere, so numbering agrees on every surface. A bound list is not read as
// a list: it shows its field's value, or the no-value placeholder (`displayBlock`), as one paragraph.
// Blocks, items, nested lists and Lists are read as own data: no getter or Array.prototype member runs, a prototype
// never supplies a key, a hole is no item, a list's length is read once and must be one, and a hostile proxy reads as
// no data instead of throwing. A number that is not finite is no words, and numbering never passes a safe integer.
import { hasText } from './block-words.js';
import { boundField } from './bound-display.js';
import { isList, ownItems, ownLength, ownList, ownRecord } from './own-data.js';
import { richText } from './rich-text.js';

/** @typedef {{ text: string, checked: boolean, lists: List[] }} ListItem */
/** @typedef {{ ordered: boolean, start: number, task: boolean, items: ListItem[] }} List */
/** @typedef {{ indent: number, marker: string, text: string }} ListLine */

// Lists nest at most this many levels below the block; deeper lists are left out, never drawn off the page.
const MAX_LEVELS = 6;
// Unordered markers by nesting level, as browsers draw disc, circle and square.
const BULLETS = Object.freeze(['•', '◦', '▪']);
const TASK = Object.freeze({ done: '☑', open: '☐' });

/** Puts `value` at `index` as data: no setter on a prototype runs, Object.prototype.get cannot make it an accessor.
 * @template T @param {T[]} list @param {number} index @param {T} value */
function put(list, index, value) {
  Object.defineProperty(list, index,
    Object.assign(Object.create(null), { value, writable: true, enumerable: true, configurable: true }));
}

/** A whole number from 0, else 0. @param {unknown} value @returns {number} */
const whole = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;

/** @param {unknown} value */
function words(value) {
  let text = '';
  if (typeof value === 'string') text = value;
  else if (typeof value === 'number') text = Number.isFinite(value) ? `${value}` : '';
  else if (isList(value)) {
    try {
      const rich = richText(value);
      text = typeof rich === 'string' ? rich : '';
    } catch {
      text = '';
    }
  }
  return hasText(text) ? text.replace(/\s+/g, ' ').trim() : '';
}

/** @param {Record<string, unknown>} data */
const keyOf = (data) => words(data.text) ? 'text' : words(data.content) ? 'content' : 'text';

/** The stored key that supplies an item's displayed text. @param {unknown} item */
export const listItemKey = (item) => keyOf(ownRecord(item));

/** Read one item without skipping its position in the stored array. @param {unknown} item @param {number} level
 * @returns {ListItem} */
export function listItem(item, level = 0) {
  const record = item !== null && typeof item === 'object' && !isList(item);
  const entry = record ? ownRecord(item) : ownRecord({ text: item });
  const nest = Number.isSafeInteger(level) && level >= 0 && level < MAX_LEVELS;
  const children = nest ? ownList(entry.children).items : [];
  /** @type {List[]} */ const lists = [];
  for (let i = 0; i < children.length; i += 1) {
    const child = ownRecord(children[i]);
    const nested = child.type === 'list' ? read(child, level + 1) : null;
    if (nested && nested.items.length > 0) put(lists, lists.length, nested);
  }
  return { text: words(entry[keyOf(entry)]), checked: entry.checked === true, lists };
}

/** @param {Record<string, unknown>} list own data @param {number} level @returns {List} */
function read(list, level) {
  const stored = ownList(list.items).items;
  /** @type {ListItem[]} */ const items = [];
  for (let i = 0; i < stored.length; i += 1) {
    const item = listItem(stored[i], level);
    if (item.text || item.lists.length > 0) put(items, items.length, item);
  }
  const start = typeof list.start === 'number' && Number.isSafeInteger(list.start) ? list.start : 1;
  const last = start + (items.length > 0 ? items.length - 1 : 0);
  return { ordered: list.ordered === true, start: Number.isSafeInteger(last) ? start : 1, task: list.task === true,
    items };
}

/** The list a block draws, or null for any other block and for a bound list. @param {unknown} block */
export function listOf(block) {
  const data = ownRecord(block);
  return data.type === 'list' && !boundField(data) ? read(data, 0) : null;
}

/** The own item at `index` of a list, below its own length. @param {unknown} list @param {number} index */
function itemAt(list, index) {
  if (index >= ownLength(list)) return undefined;
  try {
    const entry = Object.getOwnPropertyDescriptor(/** @type {object} */ (list), index);
    return entry !== undefined && Object.hasOwn(entry, 'value') ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** An item's marker: its number, a task's box, else a bullet for its level. An index or level that is not a whole
 * number from 0 reads as 0; a number past a safe integer is no marker. @param {List} list
 * @param {number} index @param {number} level @returns {string} */
export function listMarker(list, index, level) {
  const data = ownRecord(list), at = whole(index);
  if (data.task === true) return ownRecord(itemAt(data.items, at)).checked === true ? TASK.done : TASK.open;
  if (data.ordered !== true) return BULLETS[whole(level) % BULLETS.length];
  const number = (Number.isSafeInteger(data.start) ? data.start : 1) + at;
  return Number.isSafeInteger(number) ? `${number}.` : '';
}

/** Appends a list's lines, its nested lists after each item, at most MAX_LEVELS below the first.
 * @param {unknown} list @param {number} level @param {number} depth @param {ListLine[]} out */
function collect(list, level, depth, out) {
  const data = ownRecord(list), length = ownLength(data.items), items = ownItems(data.items);
  for (let i = 0; i < items.length && items[i][0] < length; i += 1) {
    const item = ownRecord(items[i][1]);
    const text = typeof item.text === 'string' ? item.text : '';
    put(out, out.length, { indent: level, marker: listMarker(data, items[i][0], level), text });
    const lists = depth < MAX_LEVELS ? ownList(item.lists).items : [];
    for (let j = 0; j < lists.length; j += 1) collect(lists[j], level + 1, depth + 1, out);
  }
}

/** Every item in reading order with its nesting level and marker. @param {List} list @returns {ListLine[]} */
export function listLines(list, level = 0) {
  /** @type {ListLine[]} */ const out = [];
  collect(list, whole(level), 0, out);
  return out;
}

/** A list's first words, with a fallback for editor labels. @param {List} list @param {string} [fallback] */
export function listName(list, fallback = 'List') {
  const lines = listLines(list);
  for (let i = 0; i < lines.length; i += 1) if (lines[i].text) return lines[i].text;
  return fallback;
}
