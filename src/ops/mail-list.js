// How Email draws a list block: a real `<ol start>` or `<ul>` a screen reader announces, nested lists inside their
// item (mail-list-style.js), a task item's box in its words ("☐"). Items, words, numbering and nesting are read as
// list-items.js reads them for Web and Terminal. A bound list is drawn by the caller, as its field's words.
// Content is read as own enumerable data, once per call, with built-ins taken at load: no getter, setter or prototype
// member supplies a value, and a hostile proxy is no data. A list is read by index below its own length (0 to
// 65,535); runs past 64 levels are left out. Past 1,000,000 steps and characters read, or characters of markup, it
// draws an empty list.
import { fieldPath } from '../model/binding.js';
import { isUnknownType } from '../model/content-fields.js';
import { LIST_ITEM, listBox } from './mail-list-style.js';

/** @typedef {{ text: string, checked: boolean, lists: List[] }} Item */
/** @typedef {{ ordered: boolean, start: number, task: boolean, items: Item[] }} List */
/** @typedef {(key: string) => unknown} Get */
/** @typedef {[number, unknown][]} Places */

const apply = Reflect.apply, describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;
const hasOwn = Object.hasOwn, isArray = Array.isArray, freeze = Object.freeze, isSafeInteger = Number.isSafeInteger;
const isFinite = Number.isFinite, SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set;
const mapHas = Map.prototype.has, mapDelete = Map.prototype.delete, exec = RegExp.prototype.exec;
const toWellFormed = String.prototype.toWellFormed;
// Lists nest at most this many levels below the block, as list-items.js reads them.
const MAX_LEVELS = 6;
const MAX_LENGTH = 65535, MAX_DEPTH = 64, MAX_SIZE = 1_000_000;
// What an unbound list with no items draws, to keep its place.
const EMPTY = '<p></p>';
// Thrown when reading or markup passes MAX_SIZE; never leaves the module.
const TOO_BIG = freeze({ __proto__: null });
// A rich record's word keys, first present first, as list-items.js reads them.
const WORD_KEYS = freeze(['heading', 'text', 'content', 'inline', 'runs', 'children']);
// Words a reader sees, as block-words.js `hasText` finds them.
const VISIBLE = /[^\s\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}\p{Mark}⠀]/u;
// The characters `\s` matches and `trim` drops.
const SPACES = '\t\n\v\f\r               '
  + '   　﻿';
/** @type {Record<string, true>} */ const SPACE = { __proto__: null };
for (let i = 0; i < SPACES.length; i += 1) SPACE[SPACES[i]] = true;
freeze(SPACE);
// The same references as mail-markup.js `escape`.
const ENTITY = freeze({ __proto__: null, '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;',
  '\r': '&#13;' });
const NONE = /** @type {Places} */ (freeze([]));

/** Defines `value` at `key` as data: no setter runs. @param {object} target @param {string | number} key
 * @param {unknown} value */
function put(target, key, value) {
  define(target, key, /** @type {PropertyDescriptor} */
    ({ __proto__: null, value, writable: true, enumerable: true, configurable: true }));
}

/** One call's reading: each (object, key) described once, and every step counted. */
function reading() {
  const known = new SavedMap();
  let size = 0;
  /** @param {number} steps */
  const spend = (steps) => {
    if ((size += steps) > MAX_SIZE) throw TOO_BIG;
  };
  /** @param {object} value @returns {{ list: boolean, hostile: boolean, fields: Map<string, unknown>,
   * items: Places | undefined }} */
  const about = (value) => {
    let seen = apply(mapGet, known, [value]);
    if (seen === undefined) {
      seen = { __proto__: null, list: false, hostile: false, fields: new SavedMap(), items: undefined };
      try {
        seen.list = isArray(value);
      } catch {
        seen.hostile = true;
      }
      apply(mapSet, known, [value, seen]);
    }
    return seen;
  };
  /** Whether the value is a list; a revoked proxy is none. @param {unknown} value */
  const isList = (value) => value !== null && typeof value === 'object' && about(value).list;
  /** The own enumerable data value at `key` (a list's `length` too); once a trap throws, the object has none.
   * @param {unknown} value @param {string} key */
  const own = (value, key) => {
    if (value === null || typeof value !== 'object') return undefined;
    const seen = about(value);
    if (!seen.hostile && !apply(mapHas, seen.fields, [key])) {
      /** @type {unknown} */ let found;
      try {
        const field = describe(value, key);
        if (field !== undefined && (field.enumerable === true || key === 'length') && hasOwn(field, 'value')) {
          found = field.value;
        }
      } catch {
        seen.hostile = true;
      }
      apply(mapSet, seen.fields, [key, found]);
    }
    return seen.hostile ? undefined : apply(mapGet, seen.fields, [key]);
  };
  /** A record's own data at `key`; a list is no record. @param {unknown} value @param {string} key */
  const field = (value, key) => isList(value) ? undefined : own(value, key);
  /** A list's own enumerable data places below its own length, in order, each index described once: none when it
   * is no list, its length is not 0 to 65,535 or a trap throws. @param {unknown} value @returns {Places} */
  const places = (value) => {
    if (!isList(value)) return NONE;
    const seen = about(/** @type {object} */ (value));
    if (seen.items !== undefined) return seen.items;
    const length = own(value, 'length');
    const n = /** @type {number} */ (length), last = isSafeInteger(n) && n >= 0 && n <= MAX_LENGTH ? n : 0;
    spend(/** @type {number} */ (last));
    /** @type {Places} */ let items = [];
    try {
      for (let i = 0; i < /** @type {number} */ (last); i += 1) {
        const place = describe(/** @type {object} */ (value), i);
        if (place !== undefined && place.enumerable === true && hasOwn(place, 'value')) {
          put(items, items.length, [i, place.value]);
        }
      }
    } catch {
      seen.hostile = true;
      items = [];
    }
    return (seen.items = items);
  };
  return { spend, isList, own, field, places };
}

/** @typedef {ReturnType<typeof reading>} Reading */

/** The words of inline runs, blocks of runs or text nodes, as list-items.js reads them: an object inside itself
 * gives its words once. A frame is [node, leaving, blocks, depth]. @param {Reading} at @param {unknown} value */
function runText(at, value) {
  /** @type {[unknown, boolean, boolean, number][]} */ const stack = [];
  const path = new SavedMap();
  let text = '';
  put(stack, 0, [value, false, false, 0]);
  while (stack.length > 0) {
    const frame = stack[stack.length - 1], node = frame[0], leaving = frame[1], blocks = frame[2], depth = frame[3];
    stack.length -= 1;
    at.spend(1);
    if (typeof node === 'string') {
      at.spend(node.length);
      text += node;
    } else if (leaving) apply(mapDelete, path, [node]);
    else if (node !== null && typeof node === 'object' && !apply(mapHas, path, [node]) && depth < MAX_DEPTH) {
      apply(mapSet, path, [node, true]);
      put(stack, stack.length, [node, true, false, 0]);
      if (at.isList(node)) {
        const items = at.places(node);
        at.spend(blocks ? 2 * items.length : items.length);
        for (let i = items.length - 1; i >= 0; i -= 1) {
          if (blocks) put(stack, stack.length, [' ', false, false, 0]);
          put(stack, stack.length, [items[i][1], false, false, depth + 1]);
        }
      } else if (!isUnknownType(at.field(node, 'type'))) {
        const own = at.field(node, 'type') === 'text' ? at.field(node, 'value') : undefined;
        let next = typeof own === 'string' ? own : undefined;
        for (let i = WORD_KEYS.length - 1; i >= 0; i -= 1) next = at.field(node, WORD_KEYS[i]) ?? next;
        const inner = at.field(node, 'blocks'), isBlocks = at.isList(inner);
        put(stack, stack.length, [isBlocks ? inner : next, false, isBlocks, depth + 1]);
      }
    }
  }
  return text;
}

/** A value's words, spaces run together and trimmed. @param {Reading} at @param {unknown} value */
function words(at, value) {
  const text = typeof value === 'string' ? value : typeof value === 'number' ? (isFinite(value) ? `${value}` : '')
    : at.isList(value) ? runText(at, value) : '';
  if (text === '' || apply(exec, VISIBLE, [text]) === null) return '';
  at.spend(text.length);
  let out = '', gap = false;
  for (let i = 0; i < text.length; i += 1) {
    if (SPACE[text[i]] === true) gap = out !== '';
    else {
      out += gap ? ' ' + text[i] : text[i];
      gap = false;
    }
  }
  return out;
}

/** One item, as list-items.js `listItem` reads it. @param {Reading} at @param {unknown} item @param {number} level
 * @returns {Item} */
function readItem(at, item, level) {
  const record = item !== null && typeof item === 'object' && !at.isList(item);
  /** @type {Get} */ const get = record ? (key) => at.field(item, key) : (key) => key === 'text' ? item : undefined;
  const children = level < MAX_LEVELS ? at.places(get('children')) : NONE;
  /** @type {List[]} */ const lists = [];
  for (let i = 0; i < children.length; i += 1) {
    at.spend(1);
    const child = children[i][1];
    if (at.field(child, 'type') !== 'list') continue;
    const nested = readList(at, (key) => at.field(child, key), level + 1);
    if (nested.items.length > 0) put(lists, lists.length, nested);
  }
  const text = words(at, get('text')) || words(at, get('content'));
  return /** @type {Item} */ ({ __proto__: null, text, checked: get('checked') === true, lists });
}

/** A list, as list-items.js reads it. @param {Reading} at @param {Get} get @param {number} level @returns {List} */
function readList(at, get, level) {
  const stored = at.places(get('items'));
  /** @type {Item[]} */ const items = [];
  for (let i = 0; i < stored.length; i += 1) {
    at.spend(1);
    const item = readItem(at, stored[i][1], level);
    if (item.text || item.lists.length > 0) put(items, items.length, item);
  }
  const from = get('start'), start = typeof from === 'number' && isSafeInteger(from) ? from : 1;
  const last = start + (items.length > 0 ? items.length - 1 : 0);
  return /** @type {List} */ ({ __proto__: null, ordered: get('ordered') === true,
    start: isSafeInteger(last) ? start : 1, task: get('task') === true, items });
}

/** Appends `piece` to the markup so far, refused past MAX_SIZE. @param {string} out @param {string} piece */
function grow(out, piece) {
  if (out.length + piece.length > MAX_SIZE) throw TOO_BIG;
  return out + piece;
}

/** @param {List} list @param {number} level @returns {string} */
function draw(list, level) {
  const numbered = list.ordered && !list.task;
  const tag = numbered ? 'ol' : 'ul';
  const start = numbered && list.start !== 1 ? ` start="${list.start}"` : '';
  const kind = numbered ? 'decimal' : list.task ? 'none' : undefined;
  let out = `<${tag}${start}${listBox(level, kind)}>`;
  for (let i = 0; i < list.items.length; i += 1) {
    const item = list.items[i], text = item.text;
    // The box list-items.js `listMarker` gives a task item.
    const words = apply(toWellFormed, list.task ? `${item.checked ? '☑' : '☐'}${text && ` ${text}`}` : text, []);
    out = grow(out, `<li${LIST_ITEM}><div dir="auto">`);
    for (let j = 0; j < words.length; j += 1) out = grow(out, ENTITY[words[j]] ?? words[j]);
    out = grow(out, '</div>');
    for (let j = 0; j < item.lists.length; j += 1) out = grow(out, draw(item.lists[j], level + 1));
    out = grow(out, '</li>');
  }
  return grow(out, `</${tag}>`);
}

/** The list, or undefined for a bound list; no items, or content refused as too big, draw EMPTY.
 * @param {Record<string, unknown>} content the mail node's content, the block without its id and type
 * @returns {string | undefined} */
export function mailList(content) {
  try {
    const at = reading();
    const bound = at.field(at.own(content, 'binding'), 'field');
    if (typeof bound === 'string' && fieldPath(bound)) return;
    const list = readList(at, (key) => at.own(content, key), 0);
    return list.items.length ? draw(list, 0) : EMPTY;
  } catch (error) {
    if (error === TOO_BIG) return EMPTY;
    throw error;
  }
}
