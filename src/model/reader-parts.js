// A block as readers may have it, and what they are not shown of it. Known types and known fields go on untouched,
// word for word (block-fields.js). An unknown field goes. A block of a type this editor doesn't know keeps only its
// type and place, for the neutral line plain-read.js writes; inside a line of text it goes. All that was left out is
// listed for the author, with its words. Read as own data, a bounded number of values, with built-ins taken at load.
import { fieldsOfType, INLINE_FIELDS, isKnown, isReference } from './block-fields.js';
import { cleanWords, hasText } from './block-words.js';
import { isList } from './own-data.js';
import { cut, cutLetters, isInline, itemAt, push, recordOf, sizeOf, trimmed } from './plain-tools.js';

/** @typedef {import('./plain-tools.js').Data} Data */
/** @typedef {import('./block-fields.js').Kind} Kind */
/** One thing readers are not shown: a field (`at`), or a whole block of an unknown `type`, with its words.
 * @typedef {{ at: string, type?: string, lines: { at: string, text: string }[] }} Hidden */
/** `done`: what each object became, `undefined` while it is being read, as a page's memory may share or repeat one.
 * @typedef {{ found: Hidden[] | null, left: number, chars: number, cut: boolean,
 *   done: Map<unknown, { kind: Kind, line: boolean, next?: any, open: boolean }> }} Walk */

const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set;
const call = Reflect.apply, keysOf = Object.keys, finite = Number.isFinite;
const MAX_DEPTH = 64, MAX_VALUES = 250000, MAX_CHARS = 20000, MAX_FOUND = 200;

/** Where a document field puts its value, on a block of any type (binding.js). @type {Record<string, Kind>} */
const FILLED = Object.freeze(Object.assign(Object.create(null), { text: 'words', content: 'words',
  heading: 'words', label: 'words', href: 'setting', src: 'setting', alt: 'words' }));

/** @param {string} at @param {string | number} name */
const under = (at, name) => typeof name === 'number' ? `${at}${at ? ' ' : ''}${name + 1}`
  : at ? `${at} › ${name}` : name;

/** Adds words for the author: a part of the same line goes on the line. @param {Walk} w @param {Hidden} part
 * @param {string} at @param {string} raw */
function say(w, part, at, raw) {
  const text = cleanWords(raw.length > w.chars ? cutLetters(raw, w.chars) : raw, false);
  if (raw.length > w.chars) w.cut = true;
  if (!hasText(text)) return;
  w.chars -= text.length;
  const last = part.lines[part.lines.length - 1];
  if (last && last.at === at) last.text += ` ${text}`;
  else push(part.lines, { at, text });
}

/** Every word under a value nobody knows. @param {Walk} w @param {Hidden} part @param {unknown} value
 * @param {string} at @param {number} depth @param {boolean} [first] */
function sayAll(w, part, value, at, depth, first = false) {
  if (value == null) return;
  if (depth > MAX_DEPTH || w.chars <= 0 || w.left-- <= 0) { w.cut = true; return; }
  if (typeof value === 'string') return say(w, part, at, value);
  if (typeof value === 'boolean' || (typeof value === 'number' && finite(value))) return say(w, part, at, `${value}`);
  const d = recordOf(value);
  if (!d) {
    for (let i = 0, size = sizeOf(value); i < size && w.left > 0; i++) {
      const item = itemAt(value, i), type = recordOf(item)?.type;
      sayAll(w, part, item, isInline(type) ? at : under(at, i), depth + 1);
    }
    return;
  }
  const inline = !first && isInline(d.type), keys = call(keysOf, undefined, [d]);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key === 'id' || key === '_key' || key === '_id' || (key === 'type' && (first || inline))) continue;
    sayAll(w, part, d[key], inline && INLINE_FIELDS[key] === 'words' ? at : under(at, key), depth + 1);
  }
}

/** Lists a value readers don't get, unless it says nothing. @param {Walk} w @param {unknown} value @param {string} at
 * @param {string} [type] the unknown type of a whole block */
function hide(w, value, at, type) {
  if (!w.found || w.found.length >= MAX_FOUND) return;
  /** @type {Hidden} */ const part = { at, ...(type !== undefined && { type }), lines: [] };
  sayAll(w, part, value, at, 0, type !== undefined);
  if (type !== undefined || part.lines.length) push(w.found, part);
}

/** Whether a list is a line of text: some item is a run or a plain string. @param {Walk} w @param {unknown} list */
function isLine(w, list) {
  for (let i = 0, size = sizeOf(list); i < size && i < 200 && w.left-- > 0; i++) {
    const item = itemAt(list, i);
    if (typeof item === 'string' || isInline(recordOf(item)?.type)) return true;
  }
  return false;
}

/** An object as readers may have it, gone through once for each kind of place. One inside itself stays as it is: a
 * surface asks again for each block it draws. @param {Walk} w @param {any} value @param {Kind} kind
 * @param {string} at @param {number} depth @param {boolean} [line] @returns {any} */
function visit(w, value, kind, at, depth, line = false) {
  if (w.found || value === null || typeof value !== 'object') return visited(w, value, kind, at, depth, line);
  const seen = call(mapGet, w.done, [value]);
  if (seen?.open) return value;
  if (seen && seen.kind === kind && seen.line === line) return seen.next;
  const entry = { kind, line, next: undefined, open: true };
  call(mapSet, w.done, [value, entry]);
  entry.next = visited(w, value, kind, at, depth, line);
  entry.open = false;
  return entry.next;
}

/** The value as readers may have it: itself when nothing in it is unknown. @param {Walk} w @param {any} value
 * @param {Kind} kind @param {string} at @param {number} depth @param {boolean} line @returns {any} */
function visited(w, value, kind, at, depth, line) {
  if (value === null || typeof value !== 'object') {
    if (kind === 'source' && isReference(value)) hide(w, value, at);
    return value;
  }
  if (kind === 'setting') return value;
  if (depth > MAX_DEPTH || w.left-- <= 0) { w.cut = true; return undefined; }
  const d = recordOf(value);
  if (!d) {
    if (!isList(value)) return value;
    /** @type {any[]} */ const items = [];
    const inLine = isLine(w, value);
    let same = true;
    for (let i = 0, size = sizeOf(value); i < size && !w.cut; i++) {
      const item = itemAt(value, i), run = isInline(recordOf(item)?.type);
      const next = visit(w, item, kind, run && inLine ? at : under(at, i), depth + 1, inLine);
      same &&= next === item;
      if (next !== undefined || item === undefined) push(items, next);
    }
    return same ? value : items;
  }
  const row = typeof kind === 'object' ? kind : undefined, typed = typeof d.type === 'string' && trimmed(d.type) !== '';
  // A block that says no type is drawn as a paragraph.
  const own = depth && isInline(d.type) ? INLINE_FIELDS : typed ? fieldsOfType(d.type)
    : depth ? undefined : fieldsOfType('paragraph');
  // A row that says what type of value it is about, as an API's parameter does, is still a row.
  if (typed && !own && row?.type !== 'words') {
    hide(w, d, at, d.type);
    return line ? undefined : { ...(d.id !== undefined && { id: d.id }), type: d.type };
  }
  const shape = own ?? row ?? INLINE_FIELDS, keys = call(keysOf, undefined, [d]);
  const bound = recordOf(d.binding) !== null;
  let same = true;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i], field = shape[key] ?? row?.[key] ?? (typed ? undefined : INLINE_FIELDS[key])
      ?? (bound ? FILLED[key] : undefined);
    if (field === undefined) {
      hide(w, d[key], under(at, key));
      delete d[key];
      same = false;
      continue;
    }
    // The words of a run belong to the field that holds the line.
    const inside = shape === INLINE_FIELDS && field === 'words' && depth ? at : under(at, key);
    const next = visit(w, d[key], field, inside, depth + 1);
    if (next === d[key]) continue;
    d[key] = next;
    same = false;
  }
  return same ? value : { ...d };
}

/** The block without what this editor doesn't know: itself when it knows all of it. `cut`: it was too large to go
 * through. @param {any} block */
export function readerParts(block) {
  /** @type {Walk} */ const w = { found: null, left: MAX_VALUES, chars: 0, cut: false, done: new SavedMap() };
  const shown = visit(w, block, INLINE_FIELDS, '', 0);
  return { shown, cut: w.cut };
}

/** What readers are not shown of a block, for its author. `cut`: there was more than is listed. Never throws.
 * @param {unknown} block @returns {{ parts: Hidden[], cut: boolean }} */
export function hiddenParts(block) {
  /** @type {Hidden[]} */ const parts = [];
  /** @type {Walk} */ const w = { found: parts, left: MAX_VALUES, chars: MAX_CHARS, cut: false,
    done: new SavedMap() };
  visit(w, block, INLINE_FIELDS, '', 0);
  return { parts, cut: w.cut || parts.length >= MAX_FOUND };
}

/** Whether readers get only the neutral line for the block. @param {unknown} block */
export function isUnknownBlock(block) {
  const type = recordOf(block)?.type;
  return typeof type === 'string' && trimmed(type) !== '' && !isKnown(type);
}

const LONGEST = 40;
/** @param {string} name */
const short = (name) => name.length > LONGEST ? `${cut(name, 0, LONGEST)}…` : name;
/** What Check page says of one of them, in a block with this name. @param {Hidden} part @param {string} name */
export function hiddenWords({ at, type }, name) {
  if (type === undefined) return `Readers won’t see “${short(at)}” in “${name}”.`;
  const what = `“${short(type)}”, a type this editor doesn’t know`;
  return at ? `Readers won’t see ${short(at)} in “${name}”: it is ${what}.`
    : `Readers won’t see this block: it is ${what}.`;
}
