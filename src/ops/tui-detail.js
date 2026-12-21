// A pane's label, paragraphs and list rows. Read own data once per object, using built-ins saved at load.
// A throwing trap or revoked proxy reads as no data.
import { matches, pointAt } from '../model/anchor-text.js';
import { typeName } from '../model/block-type-name.js';
import { attributionLine, blockWords } from '../model/block-words.js';
import { paragraphRuns } from '../model/paragraph-runs.js';
import { richText } from '../model/rich-text.js';
import { leads } from './tui-callout.js';
import { wrap } from './tui-cells.js';
import { canShow } from './tui-destination.js';
import { formDetail } from './tui-form.js';
import { listRows, paneList } from './tui-list.js';

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Object.getOwnPropertyDescriptor;
const define = Object.defineProperty, hasOwn = Object.hasOwn, isArray = Array.isArray, isSafe = Number.isSafeInteger;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const indexOf = String.prototype.indexOf, sliceText = String.prototype.slice;
// What a pane folds to one space, a code point at a time: whitespace, a control or a bidi control.
const GAP = /^[\s\p{White_Space}\p{Cc}\p{Bidi_Control}]$/u;
// What block-words.js's hasText counts as words: a character that is no space, control, ignorable or mark.
const WORDS = /[^\s\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}\p{Mark}\u2800]/u;
// Deeper than a block's words, lists or questions nest. A copy stops there, so a deep key it does not need never
// overflows the stack.
const DEPTH = 64;
const NONE = Object.freeze({ __proto__: null });
// A copy still being made: an object met again inside itself is a cycle, and is left out.
const OPEN = Object.freeze({ __proto__: null });

/** @typedef {{ list: boolean, data: any }} Own */
/** @typedef {{ seen: Map<unknown, Own | null>, copies: Map<unknown, unknown> }} Reads */

/** Defines `value` at `key` as plain data: no setter on a prototype runs. @param {object} target
 * @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  define(target, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, enumerable: true, writable: true,
    configurable: true }));
}

/** An array index, written the one way a number is. @param {string} key */
function isIndex(key) {
  const index = +key;
  return isSafe(index) && index >= 0 && index < 0xffffffff && '' + index === key;
}

/** The value's own data, one pass: each string key described once (a list's `length` too), accessors and
 * non-enumerable keys left out. A list's items are its own indexes below its own length, in order, holes skipped.
 * Throws what a trap throws. @param {object} value @returns {Own} */
function ownPass(value) {
  const list = isArray(value), keys = ownKeys(value);
  /** @type {any} */ const data = { __proto__: null };
  let length = -1;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key !== 'string' || (list && key !== 'length' && !isIndex(key))) continue;
    const field = describe(value, key);
    if (field === undefined || !hasOwn(field, 'value')) continue;
    if (list && key === 'length') length = field.value;
    else if (field.enumerable === true) put(data, key, field.value);
  }
  if (!list) return { list, data };
  if (!isSafe(length) || length < 0) throw new TypeError('no own length');
  // A record's index keys are its own keys in ascending order.
  const indexes = ownKeys(data), items = [];
  for (let i = 0; i < indexes.length; i++) {
    if (+(/** @type {string} */ (indexes[i])) < length) put(items, items.length, data[indexes[i]]);
  }
  return { list, data: items };
}

/** The value's own data, read once per call: null for no object or one a trap refuses. @param {Reads} reads
 * @param {unknown} value @returns {Own | null} */
function own(reads, value) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return null;
  if (apply(mapHas, reads.seen, [value])) return apply(mapGet, reads.seen, [value]);
  let found = null;
  try {
    found = ownPass(value);
  } catch {}
  apply(mapSet, reads.seen, [value, found]);
  return found;
}

/** A deep copy of the value's own data for a helper to read: a record has no prototype, a list is dense, and an
 * object met twice is copied once; a function, a refused object, a cycle or what lies DEPTH objects down is left
 * out. @param {Reads} reads @param {unknown} value @returns {unknown} */
function copy(reads, value, depth = 0) {
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value === null || typeof value !== 'object') return value;
  if (apply(mapHas, reads.copies, [value])) {
    const done = apply(mapGet, reads.copies, [value]);
    return done === OPEN ? undefined : done;
  }
  const found = depth < DEPTH ? own(reads, value) : null;
  if (!found) return undefined;
  apply(mapSet, reads.copies, [value, OPEN]);
  /** @type {any} */ const out = found.list ? [] : { __proto__: null };
  const keys = found.list ? null : ownKeys(found.data);
  const count = found.list ? found.data.length : keys.length;
  for (let i = 0; i < count; i++) {
    if (found.list) put(out, i, copy(reads, found.data[i], depth + 1));
    else {
      const kept = copy(reads, found.data[keys[i]], depth + 1);
      if (kept !== undefined) put(out, /** @type {string} */ (keys[i]), kept);
    }
  }
  apply(mapSet, reads.copies, [value, out]);
  return out;
}

/** A record's own data, or NONE for a list or no object. @param {unknown} value @returns {any} */
const record = (value) => value !== null && typeof value === 'object' && !isArray(value) ? value : NONE;

/** `value`'s runs of whitespace and controls folded to one space, trimmed; null for no string.
 * @param {unknown} value */
function folded(value) {
  if (typeof value !== 'string') return null;
  let text = '', gap = false;
  for (let at = 0; at < value.length;) {
    const point = pointAt(value, at);
    at += point.length;
    if (matches(GAP, point)) gap = text !== '';
    else {
      text += gap ? ' ' + point : point;
      gap = false;
    }
  }
  return text;
}

/** @param {unknown} text */
const hasWords = (text) => typeof text === 'string' && matches(WORDS, text);

/** The first of a fresh list that folds to words. @param {readonly unknown[]} values */
function firstOf(values, raw = false) {
  for (let i = 0; i < values.length; i++) {
    const text = folded(values[i]);
    if (hasWords(text)) return raw ? /** @type {string} */ (values[i]) : text;
  }
  return '';
}

/** The first value that folds to words, `values` read once as an own list; '' for none or no list.
 * @param {unknown} values */
export function firstText(values) {
  const found = own({ seen: new SavedMap(), copies: new SavedMap() }, values);
  return found && found.list ? firstOf(found.data) : '';
}

/** @typedef {{ reads: Reads, fields: any, top: any }} Pane */

/** A pane read for one call: its own fields and its block's, each read once. @param {unknown} node @returns {Pane} */
function paneOf(node) {
  /** @type {Reads} */ const reads = { seen: new SavedMap(), copies: new SavedMap() };
  const found = own(reads, node);
  /** @type {any} */ const fields = found && !found.list ? found.data : NONE;
  const block = own(reads, fields.block);
  return { reads, fields, top: block && !block.list ? block.data : NONE };
}

/** @param {Pane} pane */
function labelOf({ fields, top }, raw = false) {
  if (fields.title === '') return '';
  const words = [fields.title, fields.label, fields.heading, fields.text, top.heading, top.text, top.title, top.label];
  return firstOf(words, raw) || typeName(fields.type ?? top.type);
}

/** The words a pane's label rows show. @param {unknown} node */
export const paneLabel = (node) => labelOf(paneOf(node));

/** The pane's block as the word helpers read it: a copy of its own data. formWords reads a submit that is no record
 * as `{ label: submit }`, whose prototype could answer `href`, so the copy holds that record itself.
 * @param {Pane} pane */
function blockOf(pane) {
  const block = copy(pane.reads, pane.fields.block), b = record(block);
  if (b.type === 'form' && record(b.submit) === NONE) put(b, 'submit', { __proto__: null, label: b.submit });
  return block;
}

/** A cards block's titles and bodies in reading order, as block-words.js's cardWords reads them, from a copy and by
 * index: each folded, those with words kept. @param {unknown} block @returns {string[]} */
function cardsOf(block) {
  const b = record(block), list = isArray(b.items) ? b.items : [], items = [];
  /** @type {string[]} */ const words = [];
  if (b.type !== 'cards') return words;
  if (record(b.slots) !== NONE) put(items, 0, { __proto__: null, slots: b.slots });
  for (let i = 0; i < list.length; i++) put(items, items.length, list[i]);
  for (let i = 0; i < items.length; i++) {
    const item = record(items[i]), card = record(item.slots);
    if (item === NONE) continue;
    const pair = [item.title ?? card.title, item.text ?? item.body ?? item.content ?? card.body];
    for (let j = 0; j < pair.length; j++) {
      const text = folded(richText(pair[j]));
      if (hasWords(text)) put(words, words.length, text);
    }
  }
  return words;
}

/** @param {Pane} pane @param {unknown} block @returns {string[]} */
function detailOf(pane, block) {
  const form = formDetail(block);
  if (form) return form;
  const b = record(block);
  if (b.type === 'paragraph' || b.type === 'rich-text') {
    const runs = paragraphRuns(b.text ?? b.content) ?? [];
    const links = [];
    for (const run of runs) if (run.href && canShow(run.href)) put(links, links.length, run.href);
    return links;
  }
  const shown = cardsOf(block);
  if (shown.length) {
    if (shown[0] !== labelOf(pane)) return shown;
    /** @type {string[]} */ const rest = [];
    for (let i = 1; i < shown.length; i++) put(rest, i - 1, shown[i]);
    return rest;
  }
  const parts = blockWords(block), label = labelOf(pane);
  if (!parts) return shown;
  const { title, text, attribution } = parts;
  const values = [title, text, attribution && attributionLine(attribution)];
  for (let i = 0; i < values.length; i++) {
    const value = firstOf([values[i]]);
    if (value && value !== label) put(shown, shown.length, value);
  }
  return shown;
}

/**
 * The words a pane shows below its label, each its own paragraph after a blank row: a callout's title and body and a
 * quote's text and attribution, less the one the label already shows; a form's intro, field rows and submit row
 * (`tui-form.js`; a `\n` starts a row of its own). Other blocks have none.
 * @param {unknown} node @returns {string[]}
 */
export function paneDetail(node) {
  const pane = paneOf(node);
  return detailOf(pane, blockOf(pane));
}

/** A paragraph's rows, split at each `\n`. @param {string} text */
function rowsOf(text) {
  /** @type {string[]} */ const rows = [];
  for (let from = 0; ;) {
    const at = apply(indexOf, text, ['\n', from]);
    put(rows, rows.length, apply(sliceText, text, at < 0 ? [from] : [from, at]));
    if (at < 0) return rows;
    from = at + 1;
  }
}

/** Preserve authored breaks and fold controls within each row. @param {unknown} node */
export function proseLines(node) {
  const text = labelOf(paneOf(node), true);
  if (!text) return [];
  const rows = rowsOf(text);
  for (let i = 0; i < rows.length; i++) put(rows, i, firstOf([rows[i]]));
  return rows;
}

/** Fit the pane's paragraphs and list items to its width. @param {unknown} node @param {number} cols */
export function* detailRows(node, cols) {
  const pane = paneOf(node), block = blockOf(pane);
  const pair = leads(pane.fields.type ?? pane.top.type), lead = pair[0], between = pair[1];
  const paragraphs = detailOf(pane, block);
  for (let i = 0; i < paragraphs.length; i++) {
    yield between;
    const rows = rowsOf(paragraphs[i]);
    for (let r = 0; r < rows.length; r++) {
      const lines = wrap(rows[r], cols - lead.length);
      for (let l = 0; l < lines.length; l++) yield lead + lines[l];
    }
  }
  const list = paneList({ block });
  if (!list) return;
  const rows = listRows(list, cols);
  for (let i = 0; i < rows.length; i++) yield rows[i];
}
