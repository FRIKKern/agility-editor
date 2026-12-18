// How Web draws a list block, on the canvas (DOM) and on the live page (markup) side by side so the two cannot drift,
// as prose.js and figure.js do: a native `<ul>`, or `<ol>` with its `start`, one `<li>` per item with its nested lists
// inside it. A task list keeps the box glyphs Email and Terminal draw and drops the browser's bullets. Markers,
// indents and spacing are BarkUI's element defaults, so the list adds no layout.css and follows light and dark alike.
// A list, its items, nested lists and the markup options are read as own data, each object described once per call,
// with every built-in taken at module load: no getter, setter or prototype member runs or supplies a value, a hostile
// or revoked proxy is no data, and a throwing escaper writes no words. A list draws at most MAX_DEPTH levels below
// the one it is handed (list-items.js reads no deeper), and never again inside itself.
import { listMarker } from '../model/list-items.js';

/** @typedef {import('../model/list-items.js').List} List */
/** @typedef {{ list: boolean, length: number, data: Record<string, unknown>, items: [number, unknown][] }} Own */
/** @typedef {(value: unknown) => Own} Reader */
/** @typedef {(text: string) => string} Say */

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Object.getOwnPropertyDescriptor;
const define = Object.defineProperty, assign = Object.assign, create = Object.create, freeze = Object.freeze;
const hasOwn = Object.hasOwn, isArray = Array.isArray, isInteger = Number.isInteger;
const isSafeInteger = Number.isSafeInteger, SavedMap = Map;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const mapDelete = Map.prototype.delete;

const TASK_STYLE = 'list-style: none;';
const MAX_DEPTH = 6, MAX_LENGTH = 65535;
/** @type {Own} */
const NO_DATA = freeze({ __proto__: null, list: false, length: 0, data: freeze({ __proto__: null }),
  items: /** @type {[number, unknown][]} */ (/** @type {unknown} */ (freeze([]))) });

/** Defines `value` at `key` as plain data, so no prototype setter runs. @param {object} target
 * @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  define(target, key, assign(create(null), { value, writable: true, enumerable: true, configurable: true }));
}

/** An array index, written the one way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return isSafeInteger(index) && index >= 0 && index < 0xffffffff && '' + index === key ? index : -1;
}

/** One pass over the value's own string keys, each described once (a list's `length` too); accessors and hidden keys
 * supply nothing. A list keeps its own indexes below its own length, in order; a length that is no whole number up
 * to MAX_LENGTH is no list. A trap's throw is no data. @param {object} value @returns {Own} */
function describeAll(value) {
  /** @type {Record<string, unknown>} */ const data = create(null);
  /** @type {[number, unknown][]} */ const found = [];
  let list = false, length = -1;
  try {
    list = isArray(value);
    const keys = ownKeys(value);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i], index = list && typeof key === 'string' ? indexOf(key) : -1;
      if (typeof key !== 'string' || (list && key !== 'length' && index < 0)) continue;
      const field = describe(value, key);
      if (field === undefined || !hasOwn(field, 'value')) continue;
      if (list && key === 'length') length = field.value;
      else if (field.enumerable !== true) continue;
      else if (!list) put(data, key, field.value);
      else {
        let at = found.length;
        for (; at > 0 && found[at - 1][0] > index; at -= 1) put(found, at, found[at - 1]);
        put(found, at, [index, field.value]);
      }
    }
  } catch {
    return NO_DATA;
  }
  if (!list) return { list, length: 0, data, items: found };
  if (!isInteger(length) || length < 0 || length > MAX_LENGTH) return NO_DATA;
  /** @type {[number, unknown][]} */ const items = [];
  for (let i = 0; i < found.length && found[i][0] < length; i += 1) put(items, i, found[i]);
  return { list, length, data: NO_DATA.data, items };
}

/** A reader for one call: each object is described once, however often it is met. @returns {Reader} */
function reader() {
  const seen = new SavedMap();
  return (value) => {
    if (value === null || typeof value !== 'object') return NO_DATA;
    let found = apply(mapGet, seen, [value]);
    if (found === undefined) apply(mapSet, seen, [value, found = describeAll(value)]);
    return found;
  };
}

/** A record's own data, or null for a list, no object or no data. @param {Reader} read @param {unknown} value */
function recordOf(read, value) {
  const found = read(value);
  return found === NO_DATA || found.list ? null : found.data;
}

/** A list as drawn: its tag, attributes and items, each item its index, words and nested lists. No list is an empty
 * `<ul>`. @param {Reader} read @param {unknown} value @param {number} level */
function shape(read, value, level) {
  const data = recordOf(read, value) ?? NO_DATA.data;
  const task = data.task === true, tag = data.ordered === true && !task ? 'ol' : 'ul';
  const start = isSafeInteger(data.start) ? /** @type {number} */ (data.start) : 1;
  /** @type {[string, string][]} */ const attrs = [];
  if (tag === 'ol' && start !== 1) put(attrs, attrs.length, ['start', '' + start]);
  if (task) {
    put(attrs, attrs.length, ['style', TASK_STYLE]);
    put(attrs, attrs.length, ['role', 'list']);
  }
  const stored = read(data.items), checks = [];
  /** @type {[number, string, [number, unknown][]][]} */ const items = [];
  for (let i = 0; i < stored.items.length; i += 1) {
    const index = stored.items[i][0], item = recordOf(read, stored.items[i][1]);
    if (!item) continue;
    put(items, items.length, [index, typeof item.text === 'string' ? item.text : '', read(item.lists).items]);
    put(checks, index, { __proto__: null, checked: item.checked });
  }
  define(checks, 'length', assign(create(null), { value: stored.length }));
  const shown = { __proto__: null, ordered: data.ordered, start: data.start, task, items: checks };
  for (let i = 0; task && i < items.length; i += 1) {
    const marker = listMarker(/** @type {List} */ (/** @type {unknown} */ (shown)), items[i][0], level);
    put(items[i], 1, marker + ' ' + items[i][1]);
  }
  return { tag, attrs, items };
}

/** A whole level from 0, else 0. @param {unknown} level */
const levelOf = (level) => isSafeInteger(level) && /** @type {number} */ (level) >= 0 ? /** @type {number} */ (level)
  : 0;

/** Each nested list an item may draw: a record, not past MAX_DEPTH, and not one already drawn above it.
 * @param {Reader} read @param {Map<unknown, true>} path @param {[number, unknown][]} nested @param {number} depth */
function nestedOf(read, path, nested, depth) {
  const out = [];
  for (let i = 0; depth < MAX_DEPTH && i < nested.length; i += 1) {
    const list = nested[i][1];
    if (recordOf(read, list) && !apply(mapHas, path, [list])) put(out, out.length, list);
  }
  return out;
}

/** @param {Document} doc @param {Reader} read @param {Map<unknown, true>} path @param {unknown} list
 * @param {number} level @param {number} depth */
function build(doc, read, path, list, level, depth) {
  const { tag, attrs, items } = shape(read, list, level);
  const root = doc.createElement(tag);
  for (let i = 0; i < attrs.length; i += 1) root.setAttribute(attrs[i][0], attrs[i][1]);
  apply(mapSet, path, [list, true]);
  for (let i = 0; i < items.length; i += 1) {
    const li = doc.createElement('li');
    // Each item's words have their own direction without moving the list marker or the nested items.
    const words = doc.createElement('div');
    words.dir = 'auto';
    words.textContent = items[i][1];
    li.append(words);
    const nested = nestedOf(read, path, items[i][2], depth);
    for (let j = 0; j < nested.length; j += 1) li.append(build(doc, read, path, nested[j], level + 1, depth + 1));
    root.append(li);
  }
  apply(mapDelete, path, [list]);
  return root;
}

/** The canvas list. @param {Document} doc @param {List} list */
export function buildList(doc, list, level = 0) {
  return build(doc, reader(), new SavedMap(), list, levelOf(level), 0);
}

/** @param {Say} say @param {Reader} read @param {Map<unknown, true>} path @param {unknown} list @param {string} mark
 * @param {number} level @param {number} depth @returns {string} */
function html(say, read, path, list, mark, level, depth) {
  const { tag, attrs, items } = shape(read, list, level);
  let out = '<' + tag + mark;
  for (let i = 0; i < attrs.length; i += 1) out += ' ' + attrs[i][0] + '="' + say(attrs[i][1]) + '"';
  out += '>';
  apply(mapSet, path, [list, true]);
  for (let i = 0; i < items.length; i += 1) {
    out += '<li><div dir="auto">' + say(items[i][1]) + '</div>';
    const nested = nestedOf(read, path, items[i][2], depth);
    for (let j = 0; j < nested.length; j += 1) out += html(say, read, path, nested[j], '', level + 1, depth + 1);
    out += '</li>';
  }
  apply(mapDelete, path, [list]);
  return out + '</' + tag + '>';
}

/**
 * The live page's list, the same parts as markup. `mark` is the block's data attribute (outer list only), `escape`
 * the page's escaper: words it throws on or answers with no string are left out.
 * @param {List} list @param {{ mark?: string, escape: (text: unknown) => string }} opts
 */
export function listHtml(list, opts, level = 0) {
  const read = reader(), options = recordOf(read, opts) ?? NO_DATA.data;
  const mark = typeof options.mark === 'string' && options.mark ? ' ' + options.mark : '';
  const escape = options.escape;
  /** @type {Say} */
  const say = (text) => {
    try {
      const said = typeof escape === 'function' ? apply(escape, undefined, [text]) : '';
      return typeof said === 'string' ? said : '';
    } catch {
      return '';
    }
  };
  return html(say, read, new SavedMap(), list, mark, levelOf(level), 0);
}
