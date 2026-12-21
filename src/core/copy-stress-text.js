// The words copy-stress.js stresses and measures: which keys hold copy, how a case lengthens or swaps a string, and
// the visible copy a block shows. Each reads only own data of copy-stress-read.js's copies, through built-ins taken at
// load (copy-stress-own.js); a type that is not a string names no media, link or copy kind.
import { append, ceil, graphemes, indices, isList, isRecord, join, list, matches, named, names, own, text }
  from './copy-stress-own.js';

/** @typedef {'text+40%' | 'heading-3x' | 'rtl' | 'unbroken-tokens' | 'missing' | 'empty'} Case */
/** @typedef {import('./copy-stress-bind.js').Charge} Charge */

export const COPY = names('heading title label text body content caption attribution alt');
/** The keys stressContent visits, in the order it visits them. */
export const NESTED = ['heading', 'title', 'label', 'text', 'body', 'content', 'caption', 'attribution', 'alt',
  'blocks', 'child', 'slots', 'items', 'media', 'action'];
const MEDIA = names('image figure media video audio embed');
export const LINKS = names('action link button');
const VISIBLE = /[^\s\p{Cc}\p{Default_Ignorable_Code_Point}\p{Mark}]/u;
const RTL = 'هذا نص عربي لاختبار اتجاه القراءة';
const LONG_COPY = `/${'pathsegment'.repeat(24)} ${'document_field_identifier_'.repeat(10)}`;

/** @param {unknown} value @returns {value is string} */
export const readable = (value) => typeof value === 'string' && matches(VISIBLE, value);
/** @param {unknown} value */
export const media = (value) => named(MEDIA, own(value, 'type')) || own(own(value, 'binding'), 'mode') === 'media';
/** @param {Case | undefined} name */
export const missing = (name) => name === 'missing' || name === 'empty';

/** `value` as case `name` stresses it; its length is charged before it is split, and the words added after.
 * @param {string} value @param {Case | undefined} name @param {boolean | undefined} heading @param {Charge} charge
 * @param {string} path */
export function stressText(value, name, heading, charge, path) {
  if (!readable(value)) return value;
  if (name === 'rtl') return RTL;
  if (name === 'unbroken-tokens') return LONG_COPY;
  const factor = name === 'text+40%' ? 1.4 : name === 'heading-3x' && heading ? 3 : 1;
  if (factor === 1) return value;
  charge(value.length, path);
  const parts = graphemes(value);
  const extra = ceil(parts.length * factor) - parts.length;
  charge(extra, path);
  if (extra === 1) return value + parts[0];
  const cycle = list();
  for (let round = 0; round < 2; round++) {
    append(cycle, ' ');
    for (let i = 0; i < parts.length; i++) append(cycle, parts[i]);
  }
  let tail = '';
  for (let i = 0; i < extra && i < cycle.length; i++) tail += cycle[i];
  return value + tail;
}

/** The visible copy of each item `items` holds; a hole has none. @param {unknown[]} items @param {Charge} charge */
function copies(items, charge) {
  const out = list(), at = indices(items);
  for (let i = 0; i < at.length; i++) append(out, visibleCopy(own(items, at[i]), charge));
  return out;
}
/** Rich-text runs joined by lines, a hole as an empty run; the length is charged first, as a hole costs a line.
 * @param {unknown[]} items @param {Charge} charge */
function lines(items, charge) {
  charge(items.length, 'content');
  const out = list();
  for (let i = 0; i < items.length; i++) append(out, visibleCopy(own(items, i), charge));
  return join(out, '\n');
}
/** @param {unknown[]} parts */
function readableOnly(parts) {
  const out = list();
  for (let i = 0; i < parts.length; i++) if (readable(parts[i])) append(out, parts[i]);
  return out;
}
/** @param {unknown} value */
const recordOf = (value) => isRecord(value) ? value : undefined;

/** @param {unknown} value @param {Charge} charge */
export function mediaCopy(value, charge) {
  const child = recordOf(own(value, 'child')), content = recordOf(own(value, 'content'));
  const parts = [own(value, 'caption'), own(child, 'caption'), own(content, 'caption'), own(value, 'alt'),
    own(child, 'alt'), own(content, 'alt'), own(value, 'fallback')];
  for (let i = 0; i < parts.length; i++) {
    const copy = visibleCopy(parts[i], charge);
    if (readable(copy)) return copy;
  }
  return '';
}

/** @param {unknown} value @param {Charge} charge @returns {string} */
export function visibleCopy(value, charge) {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return text(value);
  if (isList(value)) return join(copies(value, charge), '');
  if (!isRecord(value)) return '';
  if (media(value)) return mediaCopy(value, charge);
  if (named(LINKS, own(value, 'type'))) return visibleCopy(own(value, 'label') ?? own(value, 'text'), charge);
  const blocks = own(value, 'blocks'), content = own(value, 'content');
  if (isList(blocks)) return join(readableOnly(copies(blocks, charge)), '\n');
  if (own(value, 'type') === 'doc' && isList(content)) return lines(content, charge);
  const slots = recordOf(own(value, 'slots'));
  const parts = [own(value, 'title') ?? own(slots, 'title'), own(value, 'heading') ?? own(value, 'text')
    ?? own(value, 'body') ?? content ?? own(slots, 'body'), own(value, 'attribution'),
  own(value, 'media') ?? own(slots, 'media'), own(value, 'action') ?? own(slots, 'action')];
  const items = own(value, 'items');
  if (isList(items)) {
    const at = indices(items);
    for (let i = 0; i < at.length; i++) append(parts, own(items, at[i]));
  }
  return join(readableOnly(copies(parts, charge)), '\n')
    || visibleCopy(own(value, 'caption') ?? own(value, 'label'), charge);
}
