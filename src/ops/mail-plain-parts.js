// Small helpers of the text/plain part (mail-plain-text.js): the words with their address, a list's lines and the
// records a card's parts are read as. They read the call's own copies, on built-ins taken at load.
import { acceptsFieldValue, resolveBlockValue } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { listItem, listItemKey, listMarker } from '../model/list-items.js';
import { fold, trimSpace } from '../model/short-label.js';
import { relativeMailUrl } from './mail-markup.js';
import { append, blank, charge, cut, holds, isList, keys, lines, matches, put, repeat, setOf, startsWith, trimmed,
  trimmedEnd, weightOf } from './mail-plain-read.js';

/** @typedef {Record<string, unknown>} Data @typedef {import('./mail-plain-read.js').Budget} Budget */

export const CONTROL = /[\x00-\x1f\x7f-\x9f\u2028\u2029]/u;
const SPACE_OR_SLASH = /[\s\\]/u, SCHEME = /^[^/?#]*:/;
/** Lists nest at most this many levels below the block (list-items.js). */
const LEVELS = 6, { apply } = Reflect, safeInteger = Number.isSafeInteger;
/** @param {unknown} value @returns {value is number} */
const isSafe = (value) => apply(safeInteger, undefined, [value]);
export const LINK = setOf(['action', 'button', 'link']);
/** Runs whose link mark gives an address. */
const RUNS = setOf(['', 'bold', 'code', 'em', 'italic', 'paragraph', 's', 'strike', 'strikethrough', 'strong', 'text',
  'underline']);

/** The value when it is a record, else a fresh one with no prototype. @param {unknown} value @returns {Data} */
export const record = (value) => isDataRecord(value) ? /** @type {Data} */ (value) : blank();
/** The parts that say something, joined. @param {readonly unknown[]} parts @param {string} separator */
export function join(parts, separator) {
  let out = '', first = true;
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    out += (first ? '' : separator) + parts[i];
    first = false;
  }
  return out;
}
/** @param {unknown} value */
export const scalar = (value) =>
  typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number' ? '' + value : undefined;

/** @param {Data} fields @param {string} field @param {string} [fallback] */
export function boundValue(fields, field, fallback) {
  const binding = blank(), block = blank();
  put(binding, 'field', field), put(binding, 'fallback', fallback);
  put(block, 'id', ''), put(block, 'type', 'text'), put(block, 'binding', binding);
  return resolveBlockValue(/** @type {import('../model/binding.js').BindingBlock} */ (/** @type {unknown} */ (block)),
    fields);
}

/** The words, with the address after them where a reader can open it from the message. @param {string} label
 * @param {unknown} href */
export function linked(label, href) {
  if (typeof href !== 'string' || !href || matches(SPACE_OR_SLASH, href) || matches(CONTROL, href)
    || startsWith(href, '//')) return label;
  if (startsWith(href, '#') || relativeMailUrl(href)) return label;
  if (!acceptsFieldValue('url', href) && matches(SCHEME, href)) return label;
  const text = trimmed(label);
  if (!text) return href;
  const end = trimmedEnd(label).length;
  return text === href ? label : `${cut(label, 0, end)} (${href})${cut(label, end)}`;
}

const spaces = new WeakMap(), get = WeakMap.prototype.get, set = WeakMap.prototype.set;

/** The address of the first mark whose type is link. @param {unknown[]} marks */
function markHref(marks) {
  for (let i = 0; i < marks.length; i++) {
    const mark = record(marks[i]);
    if (mark.type === 'link') return record(mark.attrs).href ?? mark.href;
  }
  return undefined;
}

/** The address a piece gives its own words: a link's, or the link mark's of a run. @param {Data} node
 * @param {string} type @param {Budget} spent @param {string} [line] */
export function addressOf(node, type, spent, line) {
  if (holds(LINK, type)) return node.href ?? node.url ?? record(node.attrs).href;
  const marks = node.marks;
  if (!holds(RUNS, type) || !isList(marks)) return;
  if (line === undefined || trimmed(line)) {
    charge(spent, marks.length, 0);
    return markHref(marks);
  }
  // Spaces only join links. Scan each already charged snapshot list once, even for repeated field values.
  let link = apply(get, spaces, [marks]);
  if (!link) apply(set, spaces, [marks, link = { href: markHref(marks) }]);
  return link.href;
}

/** A saved list's lines, with the items, markers and numbers the HTML draws (list-items.js); nested items two spaces
 * further in, the walk charged. A typed item's words keep their addresses, and the blocks it holds follow them.
 * @param {Data} node @param {Budget} spent @param {(words: unknown) => string} slot what a rich slot says
 * @param {(blocks: unknown[]) => string} blocks what blocks say */
export function listText(node, spent, slot, blocks) {
  charge(spent, weightOf(node), 0);
  /** @param {Data} list @param {number} level @returns {string} */
  const read = (list, level) => {
    /** @type {{ text: string, nested: string, checked: boolean }[]} */ const items = [];
    const from = isList(list.items) ? list.items : [], pad = repeat('  ', level);
    charge(spent, from.length, level);
    for (let i = 0; i < from.length; i++) {
      const item = record(from[i]), type = typeof item.type === 'string' ? item.type : '';
      // Past the last level list-items.js reads no nested list; the walk below reads them, one level at a time.
      const { text: words, checked } = listItem(from[i], LEVELS);
      let text = words, nested = '';
      if (words && type) text = linked(trimSpace(fold(slot(item[listItemKey(item)]))), addressOf(item, type, spent));
      text ||= words;
      if (!level && isList(item.blocks) && (type === 'list-item' || type === 'listItem')) {
        text = join([text, blocks(item.blocks)], '\n');
      }
      const children = level < LEVELS && isList(item.children) ? item.children : [];
      for (let j = 0; j < children.length; j++) {
        const child = record(children[j]);
        if (child.type === 'list') nested = join([nested, read(child, level + 1)], '\n');
      }
      if (text || nested) append(items, { text, nested, checked });
    }
    const start = isSafe(list.start) && isSafe(list.start + items.length - 1) ? list.start : 1;
    const own = { ordered: list.ordered === true, start, task: list.task === true, items };
    let out = '';
    for (let i = 0; i < items.length; i++) {
      const { text, nested } = items[i], marker = listMarker(/** @type {any} */ (own), i, level);
      const hang = `${pad}${repeat(' ', marker.length + 1)}`;
      out = join([out, `${pad}${marker}${text ? ` ${lines(text, hang)}` : ''}`, nested], '\n');
    }
    return out;
  };
  return read(node, 0);
}

/** The record's own data with `type` set, as a fresh record, each key charged, without the keys in `unread`.
 * @param {unknown} value @param {string} type @param {Budget} spent @param {Data} [unread] */
export function typed(value, type, spent, unread) {
  const from = record(value), names = keys(from), out = blank();
  charge(spent, names.length, 0);
  for (let i = 0; i < names.length; i++) if (!unread?.[names[i]]) put(out, names[i], from[names[i]]);
  put(out, 'type', type);
  return out;
}
