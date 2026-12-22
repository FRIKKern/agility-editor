// A list block's items as every surface reads them, in one place so Web, the live page, Email and Terminal cannot
// drift: the PortableDoc `list` (spec/blocks.schema.json): `ordered`, `start`, `task`, and `items`, each a string or
// number, inline runs, or `{ text | content, checked, children }` whose child lists nest below it. An item with no
// words and no nested list is left out everywhere, so numbering agrees on every surface. A bound list is not read as
// a list: it shows its field's value, or the no-value placeholder (`displayBlock`), as one paragraph.
// Everything is read as own data, each key once: no getter or Array/Set.prototype member runs, a prototype supplies
// nothing, a hole is no item, a length must be one, and a hostile proxy is no data. Non-finite numbers are no words.
import { hasText } from './block-words.js';
import { boundField } from './bound-display.js';
import { isUnknownType } from './content-fields.js';
import { isList, ownRecord } from './own-data.js';
import { fold, trimSpace } from './short-label.js';

/** @typedef {{ text: string, checked: boolean, lists: List[] }} ListItem */
/** @typedef {{ ordered: boolean, start: number, task: boolean, items: ListItem[] }} List */
/** @typedef {{ indent: number, marker: string, text: string }} ListLine */
/** @typedef {{ node: unknown, leave: boolean, blocks: boolean }} Frame */

// Lists nest at most this many levels below the block; deeper lists are left out, never drawn off the page.
const MAX_LEVELS = 6;
// Unordered markers by nesting level, as browsers draw disc, circle and square.
const BULLETS = Object.freeze(['•', '◦', '▪']);
const TASK = Object.freeze({ done: '☑', open: '☐' });
// A rich record's word keys, first present first, as rich-text.js reads them.
const WORD_KEYS = Object.freeze(['heading', 'text', 'content', 'inline', 'runs', 'children']);
// Set's methods, taken once, so a replaced Set.prototype.has cannot hide every run.
const setHas = Set.prototype.has, setAdd = Set.prototype.add, setDelete = Set.prototype.delete, SavedSet = Set;
// Every other built-in, taken once, so a page that replaces one cannot change or hide an item.
const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Object.getOwnPropertyDescriptor;
const hasOwn = Object.hasOwn, defineProperty = Object.defineProperty;
const isSafe = Number.isSafeInteger, isFiniteNumber = Number.isFinite;

/** Puts `value` at `index` as data: no prototype setter or `get` applies.
 * @template T @param {T[]} list @param {number} index @param {T} value */
function put(list, index, value) {
  const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  apply(defineProperty, undefined, [list, index, entry]);
}

/** A whole number from 0, else 0. @param {unknown} value @returns {number} */
const whole = (value) => typeof value === 'number' && isSafe(value) && value >= 0 ? value : 0;

/** A list length: a safe integer from 0 to 2^32 - 1. @param {unknown} value @returns {value is number} */
const isLength = (value) => typeof value === 'number' && isSafe(value) && value >= 0 &&
  value <= 0xffffffff;

/** An array index key, written the one way String writes it. @param {string} key */
function indexOf(key) {
  const index = +key;
  return isSafe(index) && index >= 0 && index < 0xffffffff && `${index}` === key ? index : -1;
}

/** A list's own enumerable data items below its length, as [index, value] in order, each key read once: none when
 * it is no list, its length is not one, or a trap throws. @param {unknown} list */
function ownEntries(list) {
  /** @type {[number, unknown][]} */ const found = [], out = [];
  if (!isList(list)) return out;
  let length = -1;
  try {
    const keys = ownKeys(list);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i], index = typeof key === 'string' ? indexOf(key) : -1;
      if (key !== 'length' && index < 0) continue;
      const entry = describe(list, key);
      if (entry === undefined || !hasOwn(entry, 'value')) continue;
      if (key === 'length') length = entry.value;
      else if (entry.enumerable === true) {
        let at = found.length;
        for (; at > 0 && found[at - 1][0] > index; at -= 1) put(found, at, found[at - 1]);
        put(found, at, [index, entry.value]);
      }
    }
  } catch {
    return out;
  }
  for (let i = 0; isLength(length) && i < found.length && found[i][0] < length; i += 1) put(out, i, found[i]);
  return out;
}

/** The words of inline runs, blocks of runs or text nodes, as richText reads them, from own data read once.
 * @param {unknown} value */
function runText(value) {
  /** @type {Frame[]} */ const stack = [];
  const seen = new SavedSet();
  let text = '';
  put(stack, 0, { node: value, leave: false, blocks: false });
  while (stack.length > 0) {
    const frame = stack[stack.length - 1], node = frame.node;
    stack.length -= 1;
    if (typeof node === 'string') text += node;
    else if (frame.leave) apply(setDelete, seen, [node]);
    else if (node !== null && typeof node === 'object' && !apply(setHas, seen, [node])) {
      apply(setAdd, seen, [node]);
      put(stack, stack.length, { node, leave: true, blocks: false });
      if (isList(node)) {
        const items = ownEntries(node);
        for (let i = items.length - 1; i >= 0; i -= 1) {
          if (frame.blocks) put(stack, stack.length, { node: ' ', leave: false, blocks: false });
          put(stack, stack.length, { node: items[i][1], leave: false, blocks: false });
        }
      } else {
        const data = ownRecord(node);
        if (isUnknownType(data.type)) continue;
        let next = data.type === 'text' && typeof data.value === 'string' ? data.value : undefined;
        for (let i = WORD_KEYS.length - 1; i >= 0; i -= 1) next = data[WORD_KEYS[i]] ?? next;
        const blocks = isList(data.blocks);
        put(stack, stack.length, { node: blocks ? data.blocks : next, leave: false, blocks });
      }
    }
  }
  return text;
}

/** @param {unknown} value */
function words(value) {
  const text = typeof value === 'string' ? value
    : typeof value === 'number' ? (isFiniteNumber(value) ? `${value}` : '') : isList(value) ? runText(value) : '';
  return hasText(text) ? trimSpace(fold(text)) : '';
}

/** An item's words and their key, each read once. @param {Record<string, unknown>} data */
function itemWords(data) {
  const text = words(data.text);
  if (text) return { key: 'text', text };
  const content = words(data.content);
  return content ? { key: 'content', text: content } : { key: 'text', text: '' };
}

/** The stored key that supplies an item's displayed text. @param {unknown} item */
export const listItemKey = (item) => itemWords(ownRecord(item)).key;

/** Read one item without skipping its position in the stored array. @param {unknown} item @param {number} level
 * @returns {ListItem} */
export function listItem(item, level = 0) {
  const record = item !== null && typeof item === 'object' && !isList(item);
  const entry = record ? ownRecord(item) : ownRecord({ text: item });
  const nest = isSafe(level) && level >= 0 && level < MAX_LEVELS;
  const children = nest ? ownEntries(entry.children) : [];
  /** @type {List[]} */ const lists = [];
  for (let i = 0; i < children.length; i += 1) {
    const child = ownRecord(children[i][1]);
    const nested = child.type === 'list' ? read(child, level + 1) : null;
    if (nested && nested.items.length > 0) put(lists, lists.length, nested);
  }
  return { text: itemWords(entry).text, checked: entry.checked === true, lists };
}

/** @param {Record<string, unknown>} list own data @param {number} level @returns {List} */
function read(list, level) {
  const stored = ownEntries(list.items);
  /** @type {ListItem[]} */ const items = [];
  for (let i = 0; i < stored.length; i += 1) {
    const item = listItem(stored[i][1], level);
    if (item.text || item.lists.length > 0) put(items, items.length, item);
  }
  const start = typeof list.start === 'number' && isSafe(list.start) ? list.start : 1;
  const last = start + (items.length > 0 ? items.length - 1 : 0);
  return { ordered: list.ordered === true, start: isSafe(last) ? start : 1, task: list.task === true,
    items };
}

/** The list a block draws, or null for any other block and for a bound list. @param {unknown} block */
export function listOf(block) {
  const data = ownRecord(block);
  return data.type === 'list' && !boundField(data) ? read(data, 0) : null;
}

/** The own data value at `key`, enumerable unless `hidden`. @param {unknown} value @param {PropertyKey} key
 * @param {boolean} [hidden] */
function ownAt(value, key, hidden = false) {
  try {
    const entry = describe(/** @type {object} */ (value), key);
    return entry !== undefined && (hidden || entry.enumerable === true) && hasOwn(entry, 'value')
      ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** @param {Record<string, unknown>} data @param {number} at @param {unknown} level @param {boolean} checked */
function marker(data, at, level, checked) {
  if (data.task === true) return checked ? TASK.done : TASK.open;
  if (data.ordered !== true) return BULLETS[whole(level) % BULLETS.length];
  const number = (typeof data.start === 'number' && isSafe(data.start) ? data.start : 1) + at;
  return isSafe(number) ? `${number}.` : '';
}

/** An item's marker: its number, a task's box, else a bullet for its level. An index or level that is not a whole
 * number from 0 reads as 0; a number past a safe integer is no marker. @param {List} list
 * @param {number} index @param {number} level @returns {string} */
export function listMarker(list, index, level) {
  const data = ownRecord(list), at = whole(index);
  const length = isList(data.items) ? ownAt(data.items, 'length', true) : -1;
  const item = data.task === true && isLength(length) && at < length ? ownAt(data.items, at) : undefined;
  return marker(data, at, level, ownRecord(item).checked === true);
}

/** Appends a list's lines, nested lists after their item, at most MAX_LEVELS deep; a marker comes from its item's
 * one read. @param {unknown} list @param {number} level @param {number} depth @param {ListLine[]} out */
function collect(list, level, depth, out) {
  const data = ownRecord(list), items = ownEntries(data.items);
  for (let i = 0; i < items.length; i += 1) {
    const item = ownRecord(items[i][1]);
    const text = typeof item.text === 'string' ? item.text : '';
    put(out, out.length, { indent: level, marker: marker(data, items[i][0], level, item.checked === true), text });
    const lists = depth < MAX_LEVELS ? ownEntries(item.lists) : [];
    for (let j = 0; j < lists.length; j += 1) collect(lists[j][1], level + 1, depth + 1, out);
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
