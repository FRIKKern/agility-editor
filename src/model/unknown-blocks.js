// What readers are not shown of a block: each block of a type this editor doesn't know, wherever it stands, and each
// source that is only an internal reference (content-fields.js). `hiddenParts` lists them, with their words, for the
// author; `shownParts` puts what Web shows in place of each block it doesn't draw, inside one it does. Every field
// is gone through, whatever it is called. A row, a question or a tab belongs to its block, whatever its own `type`
// says. Read as own data, a bounded number of values, with built-ins taken at load.
import { cleanWords, hasText } from './block-words.js';
import { isReference, isSourced, isUnknown, isUnknownType } from './content-fields.js';
import { isList } from './own-data.js';
import { cut, cutLetters, firstItems, isInline, itemAt, listed, names, push, recordOf, sizeOf } from './plain-tools.js';

/** @typedef {import('./plain-tools.js').Data} Data */
/** @typedef {{ at: string, text: string }} Line */
/** A block of a `type` nobody knows, or a source, at a place in the block (`at`, '' for the block itself).
 * @typedef {{ at: string, type?: string, lines: Line[] }} Hidden */
/** @typedef {{ parts: Hidden[], left: number, chars: number, cut: boolean }} Walk */

const call = Reflect.apply, keysOf = Object.keys, finite = Number.isFinite;
const construct = Reflect.construct, SavedMap = Map;
const { get: mapGet, set: mapSet, has: mapHas } = Map.prototype;
const MAX_SHOWN = 2 ** 20, MAX_DEPTH = 64, MAX_VALUES = 2 ** 20, MAX_CHARS = 20000, MAX_PARTS = 200;
/** The fields whose list, or record, holds rows of the block's own, whatever their `type` says. */
const ROWS = names(['items', 'rows', 'questions', 'options', 'steps', 'tabs', 'nodes', 'bars', 'series', 'params',
  'notes', 'columns', 'submit']);
/** Whether the field holds rows. A table's columns are its header cells. @param {Data} d @param {string} key */
const hasRows = (d, key) => listed(ROWS, key) && !(key === 'columns' && d.type === 'table');
/** Whether a record in a row's place is one. A film is never a row: it has no words. @param {Data} d */
const isRow = (d) => d.type !== 'video';
/** The fields a block can't stand in: marks say how a run looks, and a binding which field fills the block.
 * @param {string} key */
export const isAside = (key) => key === 'marks' || key === 'binding';
const IDS = names(['id', '_id', '_key']);
const WORDS = names(['text', 'value', 'content', 'children', 'inline', 'runs']);

/** @param {string} at @param {string | number} name */
const under = (at, name) => typeof name === 'number' ? `${at}${at ? ' ' : ''}${name + 1}`
  : at ? `${at} › ${name}` : name;

/** Adds each word under a value, after the name of its field; the runs of one line go on one line. @param {Walk} w
 * @param {Line[]} lines @param {unknown} value @param {string} at @param {number} [depth] */
function say(w, lines, value, at, depth = 0) {
  if (value == null) return;
  if (depth > MAX_DEPTH || w.chars <= 0 || w.left-- <= 0) { w.cut = true; return; }
  if (typeof value !== 'object') {
    if (typeof value === 'number' ? !finite(value) : typeof value !== 'string' && typeof value !== 'boolean') return;
    const raw = `${value}`, text = cleanWords(raw.length > w.chars ? cutLetters(raw, w.chars) : raw, false);
    if (raw.length > w.chars) w.cut = true;
    if (!hasText(text)) return;
    w.chars -= text.length;
    const last = lines[lines.length - 1];
    if (last?.at === at) last.text += ` ${text}`;
    else push(lines, { at, text });
    return;
  }
  const d = recordOf(value);
  for (let i = 0, size = d ? 0 : sizeOf(value); i < size && w.left-- > 0; i++) {
    const item = itemAt(value, i);
    say(w, lines, item, isInline(recordOf(item)?.type) ? at : under(at, i), depth + 1);
  }
  const run = !!d && depth > 0 && isInline(d.type), keys = d ? call(keysOf, undefined, [d]) : [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (listed(IDS, key) || (key === 'type' && (run || !depth))) continue;
    say(w, lines, d[key], run && listed(WORDS, key) ? at : under(at, key), depth + 1);
  }
}

/** @param {Walk} w @param {unknown} value @param {string} at @param {number} depth @param {boolean} row whether the
 * value is a row of the block it is in @param {boolean} cites whether a source in it says where a figure is from */
function visit(w, value, at, depth, row, cites) {
  if (value === null || typeof value !== 'object') return;
  if (depth > MAX_DEPTH || w.left-- <= 0 || w.parts.length >= MAX_PARTS) { w.cut = true; return; }
  if (isList(value)) {
    for (let i = 0, size = sizeOf(value); i < size && !w.cut; i++) {
      if (w.left-- <= 0) w.cut = true;
      const item = itemAt(value, i);
      // A list in a list of rows holds blocks or words again: a column, a table's cells.
      visit(w, item, under(at, i), depth + 1, row && !isList(item), cites);
    }
    return;
  }
  const d = recordOf(value);
  if (!d) return;
  if (!row && isUnknown(d)) {
    /** @type {Line[]} */ const lines = [];
    say(w, lines, d, at);
    return push(w.parts, { at, type: d.type, lines });
  }
  const sourced = row ? cites : isSourced(d.type), keys = call(keysOf, undefined, [d]);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (sourced && (key === 'source' || key === 'sourceDefault') && isReference(d[key])) {
      push(w.parts, { at: under(at, key), lines: [{ at: under(at, key), text: cleanWords(d[key], false) }] });
    } else if (!isAside(key)) {
      visit(w, d[key], under(at, key), depth + 1, hasRows(d, key), sourced);
    }
  }
}

/** What readers are not shown of a block. `cut`: there was more than is listed. Never throws.
 * @param {unknown} block @returns {{ parts: Hidden[], cut: boolean }} */
export function hiddenParts(block) {
  /** @type {Walk} */ const w = { parts: [], left: MAX_VALUES, chars: MAX_CHARS, cut: false };
  visit(w, block, '', 0, false, false);
  return { parts: w.parts, cut: w.cut };
}

/** Whether a list is a line of text: some item is a run or a plain string. @param {unknown} list */
function isLine(list) {
  for (let i = 0, size = sizeOf(list); i < size && i < 200; i++) {
    const item = itemAt(list, i);
    if (typeof item === 'string' || isInline(recordOf(item)?.type)) return true;
  }
  return false;
}

/** A block Web draws itself, with each block in it that Web doesn't draw as `shown` gives it: its content fields as
 * words, or the neutral line. So nothing that reads the block, a cell's text or a label for a screen reader, meets the
 * stored form. In a line of text, a part of a type nobody knows goes. The block itself when nothing changes. What is
 * past the limit goes too. @template B @param {B} block @param {(d: any) => any} shown @returns {B} */
export function shownParts(block, shown) {
  /** What each object became; itself while it is being read, as a page's memory may share or repeat one. */
  const done = /** @type {Map<unknown, any>} */ (construct(SavedMap, []));
  let left = MAX_SHOWN;
  /** @param {any} value @param {number} depth @param {boolean} row @param {boolean} line @returns {any} */
  function part(value, depth, row, line) {
    if (value === null || typeof value !== 'object') return value;
    if (call(mapHas, done, [value])) return call(mapGet, done, [value]);
    if (depth > MAX_DEPTH || left-- <= 0) return undefined;
    call(mapSet, done, [value, value]);
    const out = isList(value) ? list(value, depth, row) : record(value, depth, row, line);
    call(mapSet, done, [value, out]);
    return out;
  }
  /** @param {any} value @param {number} depth @param {boolean} row */
  function list(value, depth, row) {
    const line = isLine(value);
    // Copied only from the first item that changes.
    /** @type {any[] | undefined} */ let items;
    for (let i = 0, size = sizeOf(value); i < size && left-- > 0; i++) {
      const item = itemAt(value, i), next = part(item, depth + 1, row && !isList(item), line);
      if (next !== item) items ??= firstItems(value, i);
      if (items && (next !== undefined || item === undefined)) push(items, next);
    }
    return items ?? value;
  }
  /** @param {any} value @param {number} depth @param {boolean} row @param {boolean} line */
  function record(value, depth, row, line) {
    const d = recordOf(value);
    if (!d) return value;
    if (depth && !(row && isRow(d)) && typeof d.type === 'string' && !isInline(d.type)) {
      if (line && isUnknown(d)) return undefined;
      const drawn = shown(value);
      if (drawn !== value) return drawn;
    }
    const keys = call(keysOf, undefined, [d]);
    let same = true;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], next = isAside(key) ? d[key] : part(d[key], depth + 1, hasRows(d, key), false);
      if (next === d[key]) continue;
      d[key] = next;
      same = false;
    }
    return same ? value : { ...d };
  }
  return part(block, 0, false, false);
}

/** @param {unknown} block */
export const isUnknownBlock = (block) => isUnknownType(recordOf(block)?.type);

const LONGEST = 40;
/** @param {string} name */
const short = (name) => name.length > LONGEST ? `${cut(name, 0, LONGEST)}…` : name;
/** What Check page says of one of them, in a block with this name. @param {Hidden} part @param {string} name */
export function hiddenWords({ at, type }, name) {
  if (type === undefined) return `Readers won’t see “${short(at)}” in “${name}”: it is an internal reference.`;
  const what = `“${short(type)}”, a type this editor doesn’t know`;
  return at ? `Readers won’t see ${short(at)} in “${name}”: it is ${what}.`
    : `Readers won’t see this block: it is ${what}.`;
}
